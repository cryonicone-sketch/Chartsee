package app.boxgalerie

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.pm.PackageManager
import android.os.Build
import android.text.format.Formatter
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import java.text.DateFormat
import java.util.Date

@Composable
fun SetupScreen(m: GalleryModel) {
    var host by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf("fritz.box") }
    var user by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var start by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf("") }
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).safeDrawingPadding().padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Text("BoxGalerie", style = MaterialTheme.typography.headlineMedium)
        Text("Bilder und Videos auf dem Speicher deiner FRITZ!Box ansehen, hochladen und verwalten.")
        OutlinedTextField(host, { host = it }, Modifier.fillMaxWidth(), label = { Text("Adresse der FRITZ!Box") },
            singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri))
        OutlinedTextField(user, { user = it }, Modifier.fillMaxWidth(), label = { Text("FRITZ!Box-Benutzer") }, singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email))
        OutlinedTextField(password, { password = it }, Modifier.fillMaxWidth(), label = { Text("Kennwort") }, singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password))
        OutlinedTextField(start, { start = it }, Modifier.fillMaxWidth(), label = { Text("Startordner (optional)") }, singleLine = true,
            supportingText = { Text("z. B. fritz.nas/USB-Stick/Bilder") })
        Button({ m.login(Config(host, user, password, start)) }, Modifier.fillMaxWidth(),
            enabled = m.busy == null && host.isNotBlank() && user.isNotBlank()) { Text(m.busy ?: "Verbinden") }
        m.message?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        HorizontalDivider()
        Text("Einmalig an der FRITZ!Box einstellen", style = MaterialTheme.typography.titleMedium)
        Text(
            "1. Im Browser http://fritz.box öffnen.\n" +
                "2. Heimnetz → USB / Speicher: „Speicher (NAS) aktiv“ und „Zugriff über ein Netzlaufwerk (SMB) aktiv“ einschalten.\n" +
                "3. System → FRITZ!Box-Benutzer: einem Benutzer „Zugang zu NAS-Inhalten“ mit Lesen und Schreiben geben.\n\n" +
                "Nötig ist FRITZ!OS 7.20 oder neuer. Der AVM-Mediaserver selbst kann nur abspielen; er zeigt neue Dateien an, " +
                "sobald sie auf dem Speicher liegen.",
            style = MaterialTheme.typography.bodyMedium
        )
    }
}

private sealed interface Ask {
    data object NewFolder : Ask
    data class Rename(val e: Entry) : Ask
    data class Delete(val items: List<Entry>) : Ask
    data class Info(val e: Entry) : Ask
    data object Backup : Ask
    data object Logout : Ask
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun GalleryScreen(m: GalleryModel) {
    val context = LocalContext.current
    val progress by Transfers.progress.collectAsState()
    var ask by remember { mutableStateOf<Ask?>(null) }
    var searching by remember { mutableStateOf(false) }
    val snackbar = remember { SnackbarHostState() }
    val shown = remember(m.entries, m.filter, m.sort, m.search) { visible(m.entries, m.filter, m.sort, m.search) }
    val selecting = m.selected.isNotEmpty()

    // Dateiauswahl bevorzugt, denn die Fotoauswahl ersetzt Dateinamen durch Nummern
    val files = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { m.upload(it) }
    val photos = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia()) { m.upload(it) }
    val pick = {
        try {
            files.launch(arrayOf("image/*", "video/*"))
        } catch (e: ActivityNotFoundException) {
            photos.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo))
        }
    }
    // Ohne Benachrichtigungsrecht laufen Übertragungen trotzdem, darum wird das Ergebnis nicht geprüft
    val notify = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        pick()
    }
    val backupAccess = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        val needed = if (Build.VERSION.SDK_INT >= 33) listOf(Manifest.permission.READ_MEDIA_IMAGES, Manifest.permission.READ_MEDIA_VIDEO)
        else listOf(Manifest.permission.READ_EXTERNAL_STORAGE)
        if (needed.all { p -> context.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED }) m.backup()
        else m.message = "Für die Sicherung braucht die App Zugriff auf alle Fotos und Videos."
    }

    LaunchedEffect(m.message) {
        m.message?.let { snackbar.showSnackbar(it, duration = SnackbarDuration.Long); m.message = null }
    }
    LaunchedEffect(progress.summary) {
        progress.summary?.let {
            m.refresh()
            Transfers.progress.value = Progress()
            m.message = it
        }
    }

    BackHandler(selecting || searching || !m.atTop) {
        when {
            selecting -> m.selected = emptySet()
            searching -> { searching = false; m.search = "" }
            else -> m.up()
        }
    }

    Scaffold(
        topBar = {
            if (selecting) SelectionBar(m, shown, { ask = it }) { context.startActivity(it) }
            else BrowseBar(m, searching, { searching = it; if (!it) m.search = "" }) { ask = it }
        },
        floatingActionButton = {
            if (!selecting && m.path.isNotEmpty() && m.moving.isEmpty() && m.incoming.isEmpty())
                ExtendedFloatingActionButton(
                    onClick = {
                        if (Build.VERSION.SDK_INT >= 33) notify.launch(Manifest.permission.POST_NOTIFICATIONS)
                        else pick()
                    },
                    icon = { Icon(painterResource(R.drawable.ic_upload), "Hochladen") },
                    text = { Text("Hochladen") }
                )
        },
        bottomBar = {
            Column(Modifier.background(MaterialTheme.colorScheme.surfaceContainer)) {
                if (progress.running) TransferBar(progress)
                m.busy?.let { BottomRow(it) { TextButton({ m.cancelWork() }) { Text("Abbrechen") } } }
                if (m.moving.isNotEmpty()) BottomRow("${m.moving.size} verschieben: Zielordner öffnen") {
                    TextButton({ m.moving = emptyList() }) { Text("Abbrechen") }
                    Button({ m.moveHere() }, enabled = m.path.isNotEmpty() && m.busy == null) { Text("Hierher") }
                }
                if (m.incoming.isNotEmpty()) BottomRow("${m.incoming.size} hochladen: Zielordner öffnen") {
                    TextButton({ m.incoming = emptyList() }) { Text("Abbrechen") }
                    Button({ m.uploadIncoming() }, enabled = m.path.isNotEmpty()) { Text("Hierher") }
                }
                Spacer(Modifier.navigationBarsPadding())
            }
        }
    ) { pad ->
        PullToRefreshBox(m.loading, { m.refresh() }, Modifier.padding(pad).fillMaxSize()) {
            Grid(m, shown, selecting)
        }
    }

    Dialogs(ask, m, { ask = null }) {
        ask = null
        backupAccess.launch(
            if (Build.VERSION.SDK_INT >= 33) arrayOf(Manifest.permission.READ_MEDIA_IMAGES, Manifest.permission.READ_MEDIA_VIDEO,
                Manifest.permission.ACCESS_MEDIA_LOCATION, Manifest.permission.POST_NOTIFICATIONS)
            else arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE, Manifest.permission.ACCESS_MEDIA_LOCATION)
        )
    }

    m.viewing?.let { start ->
        val media = shown.filter { it.kind == Kind.IMAGE || it.kind == Kind.VIDEO }
        if (media.any { it.path == start }) Viewer(m, media, start) else LaunchedEffect(start) { m.viewing = null }
    }
    // Zuletzt, damit Meldungen auch über der Vollansicht erscheinen
    Box(Modifier.fillMaxSize().navigationBarsPadding(), Alignment.BottomCenter) { SnackbarHost(snackbar) }
}

@Composable
private fun BottomRow(text: String, buttons: @Composable RowScope.() -> Unit) =
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(text, Modifier.weight(1f))
        buttons()
    }

@Composable
private fun TransferBar(p: Progress) = Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        val number = if (p.total > 0) "${minOf(p.done + p.skipped + p.errors.size + 1, p.total)}/${p.total}  " else ""
        Text(number + p.label.ifEmpty { "Wird vorbereitet …" }, Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
        TextButton({ Transfers.cancel() }) { Text("Abbrechen") }
    }
    if (p.fileSize > 0) LinearProgressIndicator({ percent(p) / 100f }, Modifier.fillMaxWidth())
    else LinearProgressIndicator(Modifier.fillMaxWidth())
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun BrowseBar(m: GalleryModel, searching: Boolean, setSearching: (Boolean) -> Unit, ask: (Ask) -> Unit) {
    var menu by remember { mutableStateOf(false) }
    TopAppBar(
        title = {
            if (searching) OutlinedTextField(m.search, { m.search = it }, Modifier.fillMaxWidth().padding(end = 8.dp),
                placeholder = { Text("In diesem Ordner suchen") }, singleLine = true)
            else Column {
                Text(m.path.substringAfterLast('/').ifEmpty { "BoxGalerie" }, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if ('/' in m.path) Text(parentOf(m.path), style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        },
        navigationIcon = {
            if (searching) IconButton({ setSearching(false) }) { Icon(Icons.Default.Close, "Suche schließen") }
            else if (m.path.isNotEmpty()) IconButton({ m.up() }) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Eine Ebene höher") }
        },
        actions = {
            if (!searching) IconButton({ setSearching(true) }) { Icon(Icons.Default.Search, "Suchen") }
            IconButton({ menu = true }) { Icon(Icons.Default.MoreVert, "Menü") }
            DropdownMenu(menu, { menu = false }) {
                val inFolder = m.path.isNotEmpty()
                DropdownMenuItem({ Text("Neuer Ordner") }, { menu = false; ask(Ask.NewFolder) }, enabled = inFolder)
                DropdownMenuItem({ Text("Kamera hier sichern") }, { menu = false; ask(Ask.Backup) }, enabled = inFolder)
                HorizontalDivider()
                Filter.entries.forEach { f ->
                    DropdownMenuItem({ Text(f.label) }, { m.filter = f; menu = false },
                        trailingIcon = { if (m.filter == f) Icon(Icons.Default.Check, "ausgewählt") })
                }
                HorizontalDivider()
                Sort.entries.forEach { s ->
                    DropdownMenuItem({ Text(s.label) }, { m.sort = s; menu = false },
                        trailingIcon = { if (m.sort == s) Icon(Icons.Default.Check, "ausgewählt") })
                }
                HorizontalDivider()
                DropdownMenuItem({ Text("Abmelden") }, { menu = false; ask(Ask.Logout) })
            }
        }
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SelectionBar(m: GalleryModel, shown: List<Entry>, ask: (Ask) -> Unit, launch: (android.content.Intent) -> Unit) {
    var menu by remember { mutableStateOf(false) }
    val items = m.selected.toList()
    val changeable = m.path.isNotEmpty() // Freigaben selbst lassen sich nicht ändern
    TopAppBar(
        title = { Text("${items.size}") },
        navigationIcon = { IconButton({ m.selected = emptySet() }) { Icon(Icons.Default.Close, "Auswahl aufheben") } },
        actions = {
            if (items.any { !it.isDir }) {
                IconButton({ m.download(items) }) { Icon(painterResource(R.drawable.ic_download), "Auf das Handy laden") }
                IconButton({ m.share(items, launch) }) { Icon(Icons.Default.Share, "Teilen") }
            }
            if (changeable) IconButton({ ask(Ask.Delete(items)) }) { Icon(Icons.Default.Delete, "Löschen") }
            IconButton({ menu = true }) { Icon(Icons.Default.MoreVert, "Mehr") }
            DropdownMenu(menu, { menu = false }) {
                DropdownMenuItem({ Text("Alle auswählen") }, { menu = false; m.selected = shown.toSet() })
                DropdownMenuItem({ Text("Verschieben") }, { menu = false; m.moving = items; m.selected = emptySet() }, enabled = changeable)
                if (items.size == 1) {
                    DropdownMenuItem({ Text("Umbenennen") }, { menu = false; ask(Ask.Rename(items[0])) }, enabled = changeable)
                    DropdownMenuItem({ Text("Details") }, { menu = false; ask(Ask.Info(items[0])) })
                }
            }
        }
    )
}

@Composable
private fun Grid(m: GalleryModel, shown: List<Entry>, selecting: Boolean) {
    // Eigener Scrollstand je Ordner
    val state = key(m.path) { rememberLazyGridState() }
    LazyVerticalGrid(
        GridCells.Adaptive(110.dp), Modifier.fillMaxSize(), state,
        contentPadding = PaddingValues(start = 4.dp, end = 4.dp, top = 4.dp, bottom = 96.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        val note = when {
            m.error != null -> m.error
            m.loading || shown.isNotEmpty() -> null
            m.entries.isNotEmpty() -> "Nichts Passendes in diesem Ordner. Suche oder Filter im Menü ändern."
            else -> "Dieser Ordner ist leer."
        }
        if (note != null) item(span = { GridItemSpan(maxLineSpan) }) {
            Column(Modifier.padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Text(note)
                if (m.error != null) TextButton({ m.refresh() }) { Text("Erneut versuchen") }
            }
        }
        items(shown, key = { it.path }, contentType = { it.kind }) { e ->
            Cell(e, e in m.selected,
                onClick = {
                    when {
                        selecting -> m.toggle(e)
                        e.isDir -> m.open(e.path)
                        e.kind == Kind.OTHER -> m.toggle(e)
                        else -> m.viewing = e.path
                    }
                },
                onLong = { m.toggle(e) })
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun Cell(e: Entry, selected: Boolean, onClick: () -> Unit, onLong: () -> Unit) {
    val context = LocalContext.current
    val isMedia = e.kind == Kind.IMAGE || e.kind == Kind.VIDEO
    val bitmap by produceState(if (isMedia) Images.cached(e) else null, e) {
        if (isMedia && value == null) value = Images.thumb(context, e)
    }
    Box(
        Modifier.aspectRatio(1f).clip(RoundedCornerShape(8.dp)).background(MaterialTheme.colorScheme.surfaceVariant)
            .combinedClickable(onLongClickLabel = "Auswählen", onLongClick = onLong, onClick = onClick)
    ) {
        val bmp = bitmap
        if (bmp != null) Image(bmp.asImageBitmap(), e.name, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        else Column(Modifier.fillMaxSize().padding(8.dp), Arrangement.Center, Alignment.CenterHorizontally) {
            when (e.kind) {
                Kind.FOLDER -> Icon(painterResource(R.drawable.ic_folder), "Ordner", Modifier.size(44.dp), MaterialTheme.colorScheme.primary)
                Kind.OTHER -> Icon(painterResource(R.drawable.ic_file), "Datei", Modifier.size(36.dp))
                else -> {}
            }
            Text(e.name, style = MaterialTheme.typography.bodySmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        if (e.kind == Kind.VIDEO) Icon(Icons.Default.PlayArrow, "Video",
            Modifier.align(Alignment.BottomEnd).padding(6.dp).background(Color.Black.copy(alpha = .55f), RoundedCornerShape(50)).padding(2.dp), Color.White)
        if (selected) Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.primary.copy(alpha = .4f))) {
            Icon(Icons.Default.CheckCircle, "ausgewählt", Modifier.align(Alignment.TopEnd).padding(6.dp), Color.White)
        }
    }
}

@Composable
private fun Dialogs(ask: Ask?, m: GalleryModel, close: () -> Unit, startBackup: () -> Unit) {
    val context = LocalContext.current
    when (ask) {
        null -> {}
        Ask.NewFolder -> NameDialog("Neuer Ordner", "", close) { m.createFolder(it) }
        is Ask.Rename -> NameDialog("Umbenennen", ask.e.name, close) { m.rename(ask.e, it) }
        is Ask.Delete -> {
            val dirs = ask.items.count { it.isDir }
            val what = if (ask.items.size == 1) "„${ask.items[0].name}“" else "${ask.items.size} Einträge"
            Confirm("$what löschen?",
                (if (dirs > 0) "Ordner werden mit ihrem gesamten Inhalt gelöscht. " else "") +
                    "Das löscht auf der FRITZ!Box und lässt sich nicht rückgängig machen.",
                "Löschen", close) { m.delete(ask.items) }
        }
        is Ask.Info -> AlertDialog(close, { TextButton(close) { Text("Schließen") } }, title = { Text(ask.e.name) }, text = {
            Text(buildString {
                append("Ordner: ${parentOf(ask.e.path)}")
                if (!ask.e.isDir) append("\nGröße: ${Formatter.formatFileSize(context, ask.e.size)}")
                if (ask.e.modified > 0) append("\nGeändert: ${DateFormat.getDateTimeInstance().format(Date(ask.e.modified))}")
            })
        })
        Ask.Backup -> Confirm("Kamera sichern?",
            "Alle Fotos und Videos der Handykamera werden nach „${join(m.path, "Kamera-Sicherung")}“ kopiert, sortiert nach Monat. " +
                "Bereits gesicherte Aufnahmen werden übersprungen, auf dem Handy wird nichts gelöscht.",
            "Sichern", close, startBackup)
        Ask.Logout -> Confirm("Abmelden?", "Die gespeicherten Zugangsdaten werden vom Handy entfernt.", "Abmelden", close) { m.logout() }
    }
}

@Composable
fun Confirm(title: String, text: String, action: String, close: () -> Unit, run: () -> Unit) = AlertDialog(
    onDismissRequest = close,
    confirmButton = { TextButton({ close(); run() }) { Text(action) } },
    dismissButton = { TextButton(close) { Text("Abbrechen") } },
    title = { Text(title) }, text = { Text(text) }
)

@Composable
private fun NameDialog(title: String, initial: String, close: () -> Unit, run: (String) -> Unit) {
    var name by remember { mutableStateOf(initial) }
    val problem = nameError(name)
    AlertDialog(
        onDismissRequest = close,
        confirmButton = { TextButton({ close(); run(name) }, enabled = problem == null && name != initial) { Text("OK") } },
        dismissButton = { TextButton(close) { Text("Abbrechen") } },
        title = { Text(title) },
        text = {
            OutlinedTextField(name, { name = it }, singleLine = true, isError = name.isNotEmpty() && problem != null,
                supportingText = { if (name.isNotEmpty() && problem != null) Text(problem) })
        }
    )
}
