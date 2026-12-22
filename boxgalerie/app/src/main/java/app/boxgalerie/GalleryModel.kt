package app.boxgalerie

import android.app.Application
import android.content.Intent
import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.FileProvider
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job as CoroutineJob
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

enum class Sort(val label: String) { NEWEST("Neueste zuerst"), OLDEST("Älteste zuerst"), NAME("Name"), SIZE("Größte zuerst") }
enum class Filter(val label: String) { MEDIA("Bilder & Videos"), IMAGES("Bilder"), VIDEOS("Videos"), ALL("Alle Dateien") }

fun visible(entries: List<Entry>, filter: Filter, sort: Sort, search: String): List<Entry> {
    val order: Comparator<Entry> = when (sort) {
        Sort.NEWEST -> compareByDescending { it.modified }
        Sort.OLDEST -> compareBy { it.modified }
        Sort.NAME -> compareBy { it.name.lowercase() }
        Sort.SIZE -> compareByDescending { it.size }
    }
    return entries.filter { e ->
        val fits = when (e.kind) {
            Kind.FOLDER -> true
            Kind.IMAGE -> filter != Filter.VIDEOS
            Kind.VIDEO -> filter != Filter.IMAGES
            Kind.OTHER -> filter == Filter.ALL
        }
        fits && e.name.contains(search.trim(), ignoreCase = true)
    }.sortedWith(compareBy<Entry> { !it.isDir }.then { a, b -> if (a.isDir && b.isDir) 0 else order.compare(a, b) }.thenBy { it.name.lowercase() })
}

class GalleryModel(private val app: Application) : AndroidViewModel(app) {
    private val store = ConfigStore(app)

    var config by mutableStateOf(store.load())
        private set
    var path by mutableStateOf(config?.startDir ?: "")
        private set
    var entries by mutableStateOf<List<Entry>>(emptyList())
        private set
    var loading by mutableStateOf(false)
        private set
    var busy by mutableStateOf<String?>(null)
        private set
    var error by mutableStateOf<String?>(null)
        private set
    var message by mutableStateOf<String?>(null)
    var selected by mutableStateOf<Set<Entry>>(emptySet())
    var moving by mutableStateOf<List<Entry>>(emptyList())
    /** Aus einer anderen App über "Teilen" bekommen, wartet auf die Wahl des Ordners. */
    var incoming by mutableStateOf<List<Uri>>(emptyList())
    var sort by mutableStateOf(Sort.NEWEST)
    var filter by mutableStateOf(Filter.MEDIA)
    var search by mutableStateOf("")
    /** Pfad des Bildes/Videos in der Vollansicht. */
    var viewing by mutableStateOf<String?>(null)

    private var listing: CoroutineJob? = null
    private var working: CoroutineJob? = null

    init {
        if (config != null) open(path)
        viewModelScope.launch(Dispatchers.IO) { Images.trim(app) }
    }

    fun login(c: Config) = work("Verbinde …") {
        val clean = c.copy(host = c.host.trim(), user = c.user.trim(), startDir = c.startDir.trim().replace('\\', '/').trim('/'))
        val nas = Session.connect(app, clean)
        nas.list(clean.startDir)
        store.save(clean)
        Session.use(clean, nas)
        withContext(Dispatchers.Main) {
            config = clean
            open(clean.startDir)
        }
    }

    fun logout() {
        listing?.cancel()
        Transfers.cancel()
        store.clear()
        Session.use(null, null)
        config = null
        entries = emptyList()
        path = ""
        selected = emptySet()
        moving = emptyList()
        viewModelScope.launch(Dispatchers.IO) { Images.clear(app) }
    }

    fun open(target: String) {
        if (target != path) {
            entries = emptyList()
            search = ""
            selected = emptySet()
        }
        path = target
        error = null
        loading = true
        listing?.cancel()
        listing = viewModelScope.launch {
            try {
                val list = withContext(Dispatchers.IO) {
                    try {
                        Session.nas(app).list(target)
                    } catch (e: Exception) {
                        ensureActive()
                        // Einmal mit frischer Verbindung, z. B. nach WLAN-Wechsel oder Neustart der Box
                        Session.reset()
                        Session.nas(app).list(target)
                    }
                }
                entries = list
                selected = selected.intersect(list.toSet())
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                error = friendlyMessage(e)
            }
            loading = false
        }
    }

    fun refresh() = open(path)

    val atTop: Boolean get() = path.isEmpty() || path == config?.startDir
    fun up() = open(parentOf(path))

    fun toggle(e: Entry) {
        selected = if (e in selected) selected - e else selected + e
    }

    fun upload(uris: List<Uri>) {
        if (uris.isEmpty()) return
        try {
            Transfers.upload(app, uris, path)
        } catch (e: SecurityException) {
            message = "Die andere App hat den Zugriff auf die Dateien nicht erlaubt."
        }
    }

    fun uploadIncoming() {
        upload(incoming)
        incoming = emptyList()
    }

    fun download(items: List<Entry>) {
        val files = items.filter { !it.isDir }
        if (files.isEmpty()) message = "Ordner lassen sich nicht herunterladen, bitte Dateien auswählen."
        else Transfers.enqueue(app, files.map { Job.Download(it) })
        selected = emptySet()
    }

    fun backup() = Transfers.enqueue(app, listOf(Job.Backup(join(path, "Kamera-Sicherung"))))

    fun createFolder(name: String) = work("Ordner wird angelegt …") {
        Session.nas(app).mkdir(join(path, name))
        reload()
    }

    fun rename(e: Entry, name: String) = work("Wird umbenannt …") {
        Session.nas(app).move(e, join(parentOf(e.path), name))
        reload()
    }

    fun delete(items: List<Entry>) = work("Wird gelöscht …") {
        val nas = Session.nas(app)
        try {
            items.forEach { ensureActiveNow(); nas.delete(it) }
        } finally {
            reload()
        }
    }

    fun moveHere() {
        val items = moving
        val target = path
        moving = emptyList()
        work("Wird verschoben …") {
            val nas = Session.nas(app)
            try {
                for (e in items) {
                    if (target == e.path || target.startsWith(e.path + "/"))
                        throw java.io.IOException("Ein Ordner kann nicht in sich selbst verschoben werden.")
                    if (parentOf(e.path) != target) nas.move(e, join(target, e.name))
                }
            } finally {
                reload()
            }
        }
    }

    /** Lädt die Dateien in den Zwischenspeicher und gibt sie an eine andere App weiter. */
    fun share(items: List<Entry>, launch: (Intent) -> Unit) {
        val files = items.filter { !it.isDir }
        if (files.isEmpty()) return
        work("Wird zum Teilen geladen …") {
            val nas = Session.nas(app)
            val root = File(app.cacheDir, "share")
            root.deleteRecursively()
            val uris = files.mapIndexed { i, e ->
                val out = File(root, "$i/${safeName(e.name)}").apply { parentFile!!.mkdirs() }
                val ctx = coroutineContext()
                nas.openInput(e.path).use { input -> out.outputStream().use { copy(input, it) { ctx.ensureActive() } } }
                FileProvider.getUriForFile(app, "app.boxgalerie.files", out)
            }
            val intent = Intent(if (uris.size == 1) Intent.ACTION_SEND else Intent.ACTION_SEND_MULTIPLE).apply {
                type = when {
                    files.all { it.kind == Kind.IMAGE } -> "image/*"
                    files.all { it.kind == Kind.VIDEO } -> "video/*"
                    else -> "*/*"
                }
                if (uris.size == 1) putExtra(Intent.EXTRA_STREAM, uris[0])
                else putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(uris))
                clipData = android.content.ClipData.newRawUri("", uris[0]).apply {
                    uris.drop(1).forEach { addItem(android.content.ClipData.Item(it)) }
                }
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            withContext(Dispatchers.Main) {
                selected = emptySet()
                launch(Intent.createChooser(intent, "Teilen mit"))
            }
        }
    }

    fun cancelWork() { working?.cancel() }

    private suspend fun coroutineContext() = kotlin.coroutines.coroutineContext
    private suspend fun ensureActiveNow() = kotlin.coroutines.coroutineContext.ensureActive()

    private fun reload() { viewModelScope.launch { refresh() } }

    private fun work(label: String, block: suspend () -> Unit) {
        if (busy != null) return
        busy = label
        message = null
        working = viewModelScope.launch {
            try {
                withContext(Dispatchers.IO) { block() }
            } catch (e: CancellationException) {
                message = "Abgebrochen"
            } catch (e: Exception) {
                message = friendlyMessage(e)
            } finally {
                busy = null
            }
        }
    }
}
