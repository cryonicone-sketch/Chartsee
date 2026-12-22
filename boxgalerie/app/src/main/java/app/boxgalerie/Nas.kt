package app.boxgalerie

import jcifs.CIFSContext
import jcifs.SmbConstants
import jcifs.config.PropertyConfiguration
import jcifs.context.BaseContext
import jcifs.smb.NtlmPasswordAuthenticator
import jcifs.smb.SmbAuthException
import jcifs.smb.SmbException
import jcifs.smb.SmbFile
import jcifs.smb.SmbRandomAccessFile
import java.io.IOException
import java.io.InputStream
import java.net.Inet4Address
import java.net.InetAddress
import java.util.Properties

enum class Kind { FOLDER, IMAGE, VIDEO, OTHER }

/** [path] ist relativ zum Server, z. B. "fritz.nas/Bilder/a.jpg". */
data class Entry(val path: String, val isDir: Boolean, val size: Long, val modified: Long) {
    val name: String get() = path.substringAfterLast('/')
    val kind: Kind get() = if (isDir) Kind.FOLDER else kindOf(name)
}

private val IMAGE_EXT = setOf("jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "bmp", "avif")
private val VIDEO_EXT = setOf("mp4", "m4v", "mov", "mkv", "webm", "3gp", "avi", "ts", "mts", "m2ts", "mpg", "mpeg", "flv")

fun kindOf(name: String): Kind = when (name.substringAfterLast('.', "").lowercase()) {
    in IMAGE_EXT -> Kind.IMAGE
    in VIDEO_EXT -> Kind.VIDEO
    else -> Kind.OTHER
}

fun join(dir: String, name: String) = if (dir.isEmpty()) name else "$dir/$name"
fun parentOf(path: String) = path.substringBeforeLast('/', "")

/** Gibt eine Fehlermeldung zurück oder null, wenn der Name erlaubt ist. */
fun nameError(name: String): String? = when {
    name.isBlank() -> "Bitte einen Namen eingeben."
    name.any { it in "\\/:*?\"<>|" || it < ' ' } -> "Diese Zeichen sind nicht erlaubt: \\ / : * ? \" < > |"
    name.endsWith('.') || name.endsWith(' ') || name.startsWith(' ') -> "Der Name darf nicht mit Punkt oder Leerzeichen enden."
    else -> null
}

/** Ersetzt nicht erlaubte Zeichen in Dateinamen, die vom Handy kommen. */
fun safeName(name: String): String =
    name.map { if (it in "\\/:*?\"<>|" || it < ' ') '_' else it }.joinToString("").trim().trimEnd('.').ifEmpty { "Datei" }

/** "a.jpg" -> "a (1).jpg" -> "a (2).jpg" */
fun numbered(name: String, n: Int): String {
    if (n == 0) return name
    val dot = name.lastIndexOf('.')
    return if (dot <= 0) "$name ($n)" else "${name.substring(0, dot)} ($n)${name.substring(dot)}"
}

/** Nur Adressen im Heimnetz: Zugangsdaten sollen nie ins Internet gehen. */
fun isLocal(a: InetAddress): Boolean =
    a.isSiteLocalAddress || a.isLinkLocalAddress || a.isLoopbackAddress ||
        (a !is Inet4Address && (a.address[0].toInt() and 0xfe) == 0xfc)

fun friendlyMessage(e: Throwable): String {
    val root = generateSequence(e) { it.cause }.toList()
    val status = root.filterIsInstance<SmbException>().firstOrNull()?.ntStatus
    return when {
        root.any { it is NotLocalException } -> root.first { it is NotLocalException }.message!!
        status == 0xC0000022.toInt() -> "Keine Berechtigung. Der FRITZ!Box-Benutzer braucht Lese- und Schreibrechte für NAS-Inhalte."
        root.any { it is SmbAuthException } -> "Anmeldung abgelehnt. Bitte Benutzername, Kennwort und das Recht „Zugang zu NAS-Inhalten“ prüfen."
        status == 0xC0000035.toInt() -> "Eine Datei mit diesem Namen gibt es schon."
        status == 0xC0000034.toInt() || status == 0xC000003A.toInt() || status == 0xC000000F.toInt() || status == 0xC00000CC.toInt() ->
            "Ordner oder Datei wurde nicht gefunden."
        status == 0xC000007F.toInt() -> "Der Speicher der FRITZ!Box ist voll."
        status == 0xC0000043.toInt() -> "Die Datei wird gerade von einem anderen Gerät benutzt."
        root.any { it is java.net.UnknownHostException || it is java.net.SocketException || it is java.net.SocketTimeoutException ||
            it is jcifs.util.transport.ConnectionTimeoutException } ->
            "FRITZ!Box nicht erreichbar. Ist das Handy im WLAN und der Zugriff über Netzlaufwerk (SMB) eingeschaltet?"
        else -> e.message ?: e.javaClass.simpleName
    }
}

class NotLocalException(host: String) :
    IOException("„$host“ führt nicht ins Heimnetz. Bitte mit dem WLAN der FRITZ!Box verbinden oder ihre IP-Adresse eintragen.")

/** Dateizugriff per SMB 2/3. Alle Methoden blockieren und gehören auf einen IO-Thread. */
class Nas(private val address: String, user: String, password: String) {

    private val ctx: CIFSContext = BaseContext(PropertyConfiguration(Properties().apply {
        put("jcifs.smb.client.minVersion", "SMB202")
        put("jcifs.smb.client.maxVersion", "SMB311")
        put("jcifs.smb.client.dfs.disabled", "true")
        put("jcifs.smb.client.connTimeout", "8000")
        put("jcifs.smb.client.responseTimeout", "30000")
        put("jcifs.smb.client.soTimeout", "35000")
        put("jcifs.resolveOrder", "DNS")
    })).withCredentials(NtlmPasswordAuthenticator("", user, password))

    private fun url(path: String, dir: Boolean): String {
        val host = if (':' in address) "[$address]" else address
        return "smb://$host/" + if (path.isEmpty()) "" else path + if (dir) "/" else ""
    }

    private fun file(path: String, dir: Boolean = false) = SmbFile(url(path, dir), ctx)

    fun list(path: String): List<Entry> = file(path, true).use { dir ->
        dir.listFiles().mapNotNull { f ->
            f.use {
                val name = f.name.trimEnd('/')
                // Freigaben wie IPC$, Drucker und versteckte Dateien (auch unsere .part-Dateien) ausblenden
                if (name.startsWith(".") || name.endsWith("$")) return@mapNotNull null
                if (path.isEmpty() && f.type != SmbConstants.TYPE_SHARE) return@mapNotNull null
                val isDir = path.isEmpty() || f.isDirectory
                Entry(join(path, name), isDir, if (isDir) 0 else f.length(), if (path.isEmpty()) 0 else f.lastModified())
            }
        }
    }

    fun sizeOrNull(path: String): Long? = file(path).use { if (it.exists()) it.length() else null }
    fun exists(path: String): Boolean = file(path).use { it.exists() }
    fun mkdirs(path: String) = file(path, true).use { if (!it.exists()) it.mkdirs() }
    fun mkdir(path: String) = file(path, true).use { it.mkdir() }

    /** Ordner werden samt Inhalt gelöscht. */
    fun delete(e: Entry) = file(e.path, e.isDir).use { it.delete() }

    /** Überschreibt nie ein vorhandenes Ziel. */
    fun move(e: Entry, target: String) {
        file(e.path, e.isDir).use { from -> file(target, e.isDir).use { to -> from.renameTo(to, false) } }
    }

    fun openRandom(path: String): SmbRandomAccessFile =
        SmbRandomAccessFile(url(path, false), "r", SmbConstants.DEFAULT_SHARING, ctx)

    fun openInput(path: String): InputStream = file(path).let { f ->
        val input = f.openInputStream()
        object : java.io.FilterInputStream(input) {
            override fun close() { super.close(); f.close() }
        }
    }

    /**
     * Schreibt zuerst in eine versteckte Teildatei und benennt sie erst am Ende um, damit bei einem
     * Abbruch nie eine halbe Datei unter dem richtigen Namen liegt. Gibt den endgültigen Pfad zurück.
     */
    fun upload(input: InputStream, dir: String, wantedName: String, modified: Long, onBytes: (Int) -> Unit): String {
        val name = safeName(wantedName)
        val part = file(join(dir, ".${java.util.UUID.randomUUID()}.part"))
        try {
            part.openOutputStream().use { out -> copy(input, out, onBytes) }
            if (modified > 0) runCatching { part.lastModified = modified }
            var n = 0
            while (true) {
                val target = join(dir, numbered(name, n))
                if (!exists(target)) {
                    try {
                        file(target).use { part.renameTo(it, false) }
                        return target
                    } catch (e: SmbException) {
                        if (e.ntStatus != 0xC0000035.toInt()) throw e
                    }
                }
                n++
            }
        } catch (e: Throwable) {
            runCatching { part.delete() }
            throw e
        } finally {
            part.close()
        }
    }
}

fun copy(input: InputStream, out: java.io.OutputStream, onBytes: (Int) -> Unit) {
    val buf = ByteArray(256 * 1024)
    while (true) {
        val n = input.read(buf)
        if (n < 0) return
        out.write(buf, 0, n)
        onBytes(n)
    }
}
