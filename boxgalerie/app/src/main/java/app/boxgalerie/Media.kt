package app.boxgalerie

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.media.MediaDataSource
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.util.LruCache
import androidx.exifinterface.media.ExifInterface
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.BaseDataSource
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import jcifs.smb.SmbRandomAccessFile
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.ByteBuffer
import java.security.MessageDigest

/** Liest eine NAS-Datei an beliebiger Stelle, mit kleinem Puffer gegen viele Netz-Roundtrips. */
class NasReader(nas: Nas, path: String) : AutoCloseable {
    private val file: SmbRandomAccessFile = nas.openRandom(path)
    val length: Long = file.length()
    private val buf = ByteArray(256 * 1024)
    private var bufStart = 0L
    private var bufLen = 0

    @Synchronized
    fun readAt(pos: Long, out: ByteArray, off: Int, len: Int): Int {
        if (len == 0) return 0
        if (pos >= length) return -1
        if (pos < bufStart || pos >= bufStart + bufLen) {
            bufLen = 0
            file.seek(pos)
            val n = file.read(buf, 0, minOf(buf.size.toLong(), length - pos).toInt())
            if (n <= 0) return -1
            bufStart = pos
            bufLen = n
        }
        val from = (pos - bufStart).toInt()
        val n = minOf(len, bufLen - from)
        System.arraycopy(buf, from, out, off, n)
        return n
    }

    override fun close() = file.close()
}

/** Damit spielt der Video-Player direkt vom NAS, samt Spulen, ohne vorher alles zu laden. */
@UnstableApi
class NasDataSource(private val nas: () -> Nas) : BaseDataSource(true) {
    private var reader: NasReader? = null
    private var uri: Uri? = null
    private var pos = 0L
    private var left = 0L
    private var opened = false

    override fun open(spec: DataSpec): Long {
        uri = spec.uri
        transferInitializing(spec)
        val r = NasReader(nas(), spec.uri.path!!.removePrefix("/")).also { reader = it }
        pos = spec.position
        if (pos > r.length) throw androidx.media3.datasource.DataSourceException(
            androidx.media3.common.PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE)
        left = if (spec.length == C.LENGTH_UNSET.toLong()) r.length - pos else minOf(spec.length, r.length - pos)
        opened = true
        transferStarted(spec)
        return left
    }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        if (length == 0) return 0
        if (left == 0L) return C.RESULT_END_OF_INPUT
        val n = reader!!.readAt(pos, buffer, offset, minOf(length.toLong(), left).toInt())
        if (n < 0) return C.RESULT_END_OF_INPUT
        pos += n
        left -= n
        bytesTransferred(n)
        return n
    }

    override fun getUri(): Uri? = uri

    override fun close() {
        uri = null
        try {
            reader?.close()
        } finally {
            reader = null
            if (opened) {
                opened = false
                transferEnded()
            }
        }
    }

    class Factory(private val context: Context) : DataSource.Factory {
        override fun createDataSource() = NasDataSource { Session.nas(context) }
    }
}

object Images {
    private const val THUMB = 384
    private const val FULL = 2560
    private const val DISK_LIMIT = 200L * 1024 * 1024
    private val memory = object : LruCache<String, Bitmap>((Runtime.getRuntime().maxMemory() / 6).toInt()) {
        override fun sizeOf(key: String, value: Bitmap) = value.byteCount
    }
    private val limit = Semaphore(4)

    private fun key(e: Entry) = MessageDigest.getInstance("SHA-256")
        .digest("${e.path}|${e.size}|${e.modified}".toByteArray()).joinToString("") { "%02x".format(it) }

    fun cached(e: Entry): Bitmap? = memory.get(key(e))

    suspend fun thumb(context: Context, e: Entry): Bitmap? = withContext(Dispatchers.IO) {
        val key = key(e)
        memory.get(key)?.let { return@withContext it }
        val disk = File(context.cacheDir, "thumbs/$key")
        val fromDisk = if (disk.exists()) BitmapFactory.decodeFile(disk.path) else null
        val bmp = fromDisk ?: limit.withPermit {
            ensureActive()
            runCatching {
                val nas = Session.nas(context)
                if (e.kind == Kind.VIDEO) videoFrame(nas, e.path) else exifThumb(nas, e) ?: decode(read(nas, e.path) { ensureActive() }, THUMB)
            }.getOrNull()
        } ?: return@withContext null
        memory.put(key, bmp)
        if (fromDisk == null) runCatching {
            disk.parentFile!!.mkdirs()
            val tmp = File.createTempFile("t", null, disk.parentFile)
            tmp.outputStream().use { bmp.compress(Bitmap.CompressFormat.JPEG, 85, it) }
            tmp.renameTo(disk)
        }
        bmp
    }

    suspend fun full(context: Context, e: Entry): Bitmap = withContext(Dispatchers.IO) {
        decode(read(Session.nas(context), e.path) { ensureActive() }, FULL)
    }

    /** Älteste Vorschaubilder löschen, wenn der Zwischenspeicher zu groß wird. */
    fun trim(context: Context) {
        val files = File(context.cacheDir, "thumbs").listFiles()?.sortedByDescending { it.lastModified() } ?: return
        var sum = 0L
        for (f in files) {
            sum += f.length()
            if (sum > DISK_LIMIT) f.delete()
        }
    }

    fun clear(context: Context) {
        memory.evictAll()
        File(context.cacheDir, "thumbs").deleteRecursively()
        File(context.cacheDir, "share").deleteRecursively()
    }

    private fun read(nas: Nas, path: String, check: () -> Unit): ByteArray {
        val out = ByteArrayOutputStream()
        nas.openInput(path).use { copy(it, out) { check() } }
        return out.toByteArray()
    }

    private fun decode(bytes: ByteArray, max: Int): Bitmap =
        ImageDecoder.decodeBitmap(ImageDecoder.createSource(ByteBuffer.wrap(bytes))) { d, info, _ ->
            d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            val longest = maxOf(info.size.width, info.size.height)
            if (longest > max) d.setTargetSize(
                (info.size.width.toLong() * max / longest).toInt().coerceAtLeast(1),
                (info.size.height.toLong() * max / longest).toInt().coerceAtLeast(1)
            )
        }

    /** Kamera-JPEGs enthalten eine Vorschau in den ersten 128 KB, das spart den Download des ganzen Fotos. */
    private fun exifThumb(nas: Nas, e: Entry): Bitmap? = runCatching {
        if (!e.name.endsWith(".jpg", true) && !e.name.endsWith(".jpeg", true)) return null
        val head = ByteArray(minOf(e.size, 128L * 1024).toInt())
        val n = NasReader(nas, e.path).use { r ->
            var got = 0
            while (got < head.size) {
                val k = r.readAt(got.toLong(), head, got, head.size - got)
                if (k < 0) break
                got += k
            }
            got
        }
        val exif = ExifInterface(ByteArrayInputStream(head, 0, n))
        val bmp = exif.thumbnailBitmap ?: return null
        if (minOf(bmp.width, bmp.height) < 240) return null
        if (exif.rotationDegrees == 0) return bmp
        Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, Matrix().apply { postRotate(exif.rotationDegrees.toFloat()) }, true)
    }.getOrNull()

    private fun videoFrame(nas: Nas, path: String): Bitmap? {
        val reader = NasReader(nas, path)
        val source = object : MediaDataSource() {
            override fun readAt(position: Long, buffer: ByteArray, offset: Int, size: Int) = reader.readAt(position, buffer, offset, size)
            override fun getSize() = reader.length
            override fun close() = reader.close()
        }
        val mmr = MediaMetadataRetriever()
        try {
            mmr.setDataSource(source)
            return mmr.getScaledFrameAtTime(1_000_000, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, THUMB, THUMB)
                ?: mmr.getScaledFrameAtTime(0, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, THUMB, THUMB)
        } finally {
            mmr.release()
            source.close()
        }
    }
}
