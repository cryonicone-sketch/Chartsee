package app.boxgalerie

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.ClipData
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.Environment
import android.os.IBinder
import android.os.PowerManager
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.LinkedBlockingQueue
import kotlin.concurrent.thread

sealed interface Job {
    data class Upload(val uri: Uri, val dir: String) : Job
    data class Download(val entry: Entry) : Job
    data class Backup(val dir: String) : Job
}

data class Progress(
    val running: Boolean = false,
    val label: String = "",
    val done: Int = 0,
    val total: Int = 0,
    val fileBytes: Long = 0,
    val fileSize: Long = 0,
    val skipped: Int = 0,
    val errors: List<String> = emptyList(),
    /** Ergebnis der letzten Runde; null solange nichts fertig ist. */
    val summary: String? = null,
)

object Transfers {
    val progress = MutableStateFlow(Progress())
    internal val queue = LinkedBlockingQueue<Job>()
    @Volatile internal var cancelled = false

    /** In Häppchen, weil ein Intent höchstens etwa 1 MB groß sein darf. */
    fun upload(context: Context, uris: List<Uri>, dir: String) = uris.chunked(200).forEach { part ->
        val clip = ClipData.newRawUri("", part.first())
        part.drop(1).forEach { clip.addItem(ClipData.Item(it)) }
        // ClipData + Flag gibt dem Dienst eigene Leserechte, auch wenn die App geschlossen wird
        start(context) {
            putExtra("dir", dir)
            clipData = clip
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
    }

    fun enqueue(context: Context, jobs: List<Job>) {
        queue.addAll(jobs)
        start(context) {}
    }

    fun cancel() {
        cancelled = true
        queue.clear()
    }

    private fun start(context: Context, block: Intent.() -> Unit) =
        ContextCompat.startForegroundService(context, Intent(context, TransferService::class.java).apply(block))
}

/** Überträgt Dateien nacheinander, auch bei ausgeschaltetem Bildschirm. */
class TransferService : Service() {
    private var worker: Thread? = null
    private var lastStartId = 0
    private val lock = Any()

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL, "Übertragungen", NotificationManager.IMPORTANCE_LOW)
        )
        startForeground(1, notification(Transfers.progress.value), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        if (intent?.action == ACTION_CANCEL) Transfers.cancel()
        val dir = intent?.getStringExtra("dir")
        val clip = intent?.clipData
        if (dir != null && clip != null) {
            repeat(clip.itemCount) { Transfers.queue.add(Job.Upload(clip.getItemAt(it).uri, dir)) }
        }
        synchronized(lock) {
            lastStartId = startId
            if (worker == null) worker = thread(name = "transfer") { work() }
        }
        return START_NOT_STICKY
    }

    private fun work() {
        val wake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "boxgalerie:transfer")
        @Suppress("DEPRECATION")
        val wifi = getSystemService(WifiManager::class.java).createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "boxgalerie:transfer")
        wake.acquire(6 * 60 * 60 * 1000L)
        wifi.acquire()
        Transfers.cancelled = false
        Session.reset() // Adresse neu auflösen, falls das WLAN inzwischen gewechselt hat
        Transfers.progress.value = Progress(running = true)
        try {
            while (true) {
                val job = Transfers.queue.poll()
                if (job == null) {
                    synchronized(lock) {
                        // Unter demselben Lock wie onStartCommand, damit kein neuer Auftrag liegen bleibt
                        if (Transfers.queue.isEmpty()) {
                            finish()
                            worker = null
                            stopSelf(lastStartId)
                            return
                        }
                    }
                    continue
                }
                try {
                    run(job)
                } catch (e: CancellationException) {
                    // Meldung folgt in finish()
                } catch (e: Throwable) {
                    fail(e.let { if (it is NamedFailure) it.message!! else friendlyMessage(it) })
                }
            }
        } finally {
            wifi.release()
            if (wake.isHeld) wake.release()
        }
    }

    private class NamedFailure(name: String, cause: Throwable) : Exception("$name: ${friendlyMessage(cause)}")

    private fun fail(message: String) = Transfers.progress.update { it.copy(errors = it.errors + message) }

    private fun finish() {
        Transfers.progress.update { p ->
            val parts = buildList {
                if (Transfers.cancelled) add("Abgebrochen")
                add(if (p.done == 1) "1 Datei übertragen" else "${p.done} Dateien übertragen")
                if (p.skipped > 0) add("${p.skipped} waren schon da")
                if (p.errors.isNotEmpty()) add("${p.errors.size} fehlgeschlagen (${p.errors.first()})")
            }
            Progress(done = p.done, errors = p.errors, summary = parts.joinToString(", "))
        }
    }

    private fun run(job: Job) {
        val nas = Session.nas(this)
        when (job) {
            is Job.Upload -> upload(nas, job.uri, job.dir)
            is Job.Download -> download(nas, job.entry)
            is Job.Backup -> backup(nas, job.dir)
        }
    }

    private fun begin(name: String, size: Long, pending: Int = Transfers.queue.size) {
        Transfers.progress.update {
            it.copy(label = name, fileBytes = 0, fileSize = size,
                total = it.done + it.skipped + it.errors.size + pending + 1)
        }
        showNotification()
    }

    private var lastShown = 0L
    private var unreported = 0L
    private fun onBytes(n: Int) {
        if (Transfers.cancelled) throw CancellationException()
        unreported += n
        val now = System.currentTimeMillis()
        if (now - lastShown < 500) return
        lastShown = now
        val add = unreported
        unreported = 0
        Transfers.progress.update { it.copy(fileBytes = it.fileBytes + add) }
        showNotification()
    }

    private fun completed() {
        unreported = 0
        Transfers.progress.update { it.copy(done = it.done + 1) }
    }

    private fun upload(nas: Nas, uri: Uri, dir: String) {
        val src = describe(uri)
        begin(src.name, src.size)
        try {
            (contentResolver.openInputStream(uri) ?: throw java.io.IOException("Datei nicht lesbar"))
                .use { nas.upload(it, dir, src.name, src.modified, ::onBytes) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            throw NamedFailure(src.name, e)
        }
        completed()
    }

    private class Source(val name: String, val size: Long, val modified: Long)

    private fun describe(uri: Uri): Source {
        var name: String? = null
        var size = 0L
        var modified = 0L
        runCatching {
            contentResolver.query(uri, null, null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    fun col(n: String) = c.getColumnIndex(n).takeIf { it >= 0 && !c.isNull(it) }
                    name = col(OpenableColumns.DISPLAY_NAME)?.let(c::getString)
                    size = col(OpenableColumns.SIZE)?.let(c::getLong) ?: 0
                    modified = col("datetaken")?.let(c::getLong) ?: col("last_modified")?.let(c::getLong) ?: 0
                }
            }
        }
        val fallback = SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
        var result = name ?: uri.lastPathSegment?.substringAfterLast('/') ?: fallback
        if ('.' !in result) {
            MimeTypeMap.getSingleton().getExtensionFromMimeType(contentResolver.getType(uri))?.let { result += ".$it" }
        }
        return Source(result, size, modified)
    }

    private fun download(nas: Nas, e: Entry) {
        begin(e.name, e.size)
        val (collection, folder) = when (e.kind) {
            Kind.IMAGE -> MediaStore.Images.Media.EXTERNAL_CONTENT_URI to Environment.DIRECTORY_PICTURES
            Kind.VIDEO -> MediaStore.Video.Media.EXTERNAL_CONTENT_URI to Environment.DIRECTORY_MOVIES
            else -> MediaStore.Downloads.EXTERNAL_CONTENT_URI to Environment.DIRECTORY_DOWNLOADS
        }
        var uri: Uri? = null
        try {
            uri = contentResolver.insert(collection, ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, e.name)
                mimeOf(e.name)?.let { put(MediaStore.MediaColumns.MIME_TYPE, it) }
                put(MediaStore.MediaColumns.RELATIVE_PATH, "$folder/BoxGalerie")
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }) ?: throw java.io.IOException("Speichern auf dem Handy nicht möglich")
            nas.openInput(e.path).use { input -> contentResolver.openOutputStream(uri)!!.use { copy(input, it, ::onBytes) } }
            contentResolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
        } catch (t: Throwable) {
            uri?.let { runCatching { contentResolver.delete(it, null, null) } }
            if (t is CancellationException) throw t
            throw NamedFailure(e.name, t)
        }
        completed()
    }

    /** Lädt Kameraaufnahmen nach "<dir>/JJJJ-MM/"; was dort mit gleicher Größe liegt, wird übersprungen. */
    private fun backup(nas: Nas, dir: String) {
        class Shot(val uri: Uri, val name: String, val size: Long, val time: Long)
        val shots = mutableListOf<Shot>()
        for (collection in listOf(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, MediaStore.Video.Media.EXTERNAL_CONTENT_URI)) {
            contentResolver.query(
                collection,
                arrayOf("_id", "_display_name", "_size", "datetaken", "date_modified"),
                "relative_path LIKE 'DCIM/%'", null, null
            )?.use { c ->
                while (c.moveToNext()) {
                    val time = c.getLong(3).takeIf { it > 0 } ?: (c.getLong(4) * 1000)
                    shots += Shot(Uri.withAppendedPath(collection, c.getLong(0).toString()), c.getString(1) ?: continue, c.getLong(2), time)
                }
            }
        }
        val month = SimpleDateFormat("yyyy-MM", Locale.US)
        val groups = shots.sortedBy { it.time }.groupBy { month.format(Date(it.time)) }
        val original = checkSelfPermission(android.Manifest.permission.ACCESS_MEDIA_LOCATION) ==
            android.content.pm.PackageManager.PERMISSION_GRANTED
        var left = shots.size
        for ((name, group) in groups) {
            val target = join(dir, name)
            nas.mkdirs(target)
            val present = nas.list(target).associate { it.name to it.size }.toMutableMap()
            for (s in group) {
                if (Transfers.cancelled) throw CancellationException()
                left--
                // Auch "a (1).jpg" prüfen, falls zwei Aufnahmen gleich heißen
                val wanted = safeName(s.name)
                val known = generateSequence(0) { it + 1 }.map { present[numbered(wanted, it)] }.takeWhile { it != null }.any { it == s.size }
                if (known) {
                    Transfers.progress.update { it.copy(skipped = it.skipped + 1) }
                    continue
                }
                begin(s.name, s.size, left)
                try {
                    val uri = if (original) MediaStore.setRequireOriginal(s.uri) else s.uri
                    val path = contentResolver.openInputStream(uri)!!.use { nas.upload(it, target, s.name, s.time, ::onBytes) }
                    present[path.substringAfterLast('/')] = s.size
                    completed()
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    fail("${s.name}: ${friendlyMessage(e)}")
                    // Ist die Box weg, nicht jede weitere Datei einzeln scheitern lassen
                    if (runCatching { nas.exists(target) }.isFailure) return
                }
            }
        }
    }

    private fun showNotification() =
        getSystemService(NotificationManager::class.java).notify(1, notification(Transfers.progress.value))

    private fun notification(p: Progress): Notification {
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val cancel = PendingIntent.getService(
            this, 1, Intent(this, TransferService::class.java).setAction(ACTION_CANCEL), PendingIntent.FLAG_IMMUTABLE
        )
        return Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_upload)
            .setContentTitle(if (p.total > 0) "Übertragung ${minOf(p.done + p.skipped + p.errors.size + 1, p.total)} von ${p.total}" else "Übertragung")
            .setContentText(p.label)
            .setProgress(100, percent(p), p.fileSize <= 0)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(open)
            .addAction(Notification.Action.Builder(null, "Abbrechen", cancel).build())
            .build()
    }

    private companion object {
        const val CHANNEL = "transfer"
        const val ACTION_CANCEL = "cancel"
    }
}

fun percent(p: Progress) = if (p.fileSize <= 0) 0 else (p.fileBytes * 100 / p.fileSize).toInt().coerceIn(0, 100)

fun mimeOf(name: String): String? =
    MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase())
