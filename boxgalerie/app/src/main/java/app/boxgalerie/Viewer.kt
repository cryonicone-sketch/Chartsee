package app.boxgalerie

import android.view.WindowManager
import androidx.activity.compose.BackHandler
import androidx.annotation.OptIn
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculatePan
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChanged
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.PlayerView
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay

private const val SLIDE_MS = 4000L

@Composable
fun Viewer(m: GalleryModel, media: List<Entry>, start: String) {
    val context = LocalContext.current
    val pager = rememberPagerState(media.indexOfFirst { it.path == start }.coerceAtLeast(0)) { media.size }
    var bars by remember { mutableStateOf(true) }
    var zoomed by remember { mutableStateOf(false) }
    var slideshow by remember { mutableStateOf(false) }
    var deleting by remember { mutableStateOf<Entry?>(null) }
    val current = media.getOrNull(pager.currentPage) ?: return

    BackHandler { m.viewing = null }
    LaunchedEffect(pager.settledPage) { zoomed = false; m.viewing = current.path }
    LaunchedEffect(slideshow, pager.settledPage) {
        if (!slideshow) return@LaunchedEffect
        delay(SLIDE_MS)
        // Videos überspringt die Diashow
        val next = (1..media.size).map { (pager.settledPage + it) % media.size }.firstOrNull { media[it].kind == Kind.IMAGE }
        if (next == null || next == pager.settledPage) slideshow = false else pager.scrollToPage(next)
    }
    KeepScreenOn(slideshow)

    Box(Modifier.fillMaxSize().background(Color.Black)) {
        HorizontalPager(pager, Modifier.fillMaxSize(), key = { media[it].path }, userScrollEnabled = !zoomed) { page ->
            val e = media[page]
            if (e.kind == Kind.IMAGE) ZoomImage(e, { zoomed = it }) { bars = !bars; slideshow = false }
            else if (page == pager.settledPage) Video(e) { bars = it }
        }
        if (bars && !slideshow) Row(
            Modifier.fillMaxWidth().background(Color.Black.copy(alpha = .5f)).statusBarsPadding(),
            verticalAlignment = Alignment.CenterVertically
        ) {
            IconButton({ m.viewing = null }) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Zurück", tint = Color.White) }
            Text(current.name, Modifier.weight(1f), Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (current.kind == Kind.IMAGE && media.count { it.kind == Kind.IMAGE } > 1)
                IconButton({ slideshow = true }) { Icon(Icons.Default.PlayArrow, "Diashow", tint = Color.White) }
            IconButton({ m.download(listOf(current)) }) { Icon(painterResource(R.drawable.ic_download), "Auf das Handy laden", tint = Color.White) }
            IconButton({ m.share(listOf(current)) { context.startActivity(it) } }) { Icon(Icons.Default.Share, "Teilen", tint = Color.White) }
            IconButton({ deleting = current }) { Icon(Icons.Default.Delete, "Löschen", tint = Color.White) }
        }
        m.busy?.let {
            Text(it, Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(24.dp)
                .background(Color.Black.copy(alpha = .7f)).padding(12.dp), Color.White)
        }
    }
    deleting?.let { e ->
        Confirm("„${e.name}“ löschen?", "Das löscht auf der FRITZ!Box und lässt sich nicht rückgängig machen.", "Löschen", { deleting = null }) {
            m.viewing = null
            m.delete(listOf(e))
        }
    }
}

@Composable
private fun KeepScreenOn(on: Boolean) {
    val window = (LocalContext.current as android.app.Activity).window
    DisposableEffect(on) {
        if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        onDispose { window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
    }
}

@Composable
private fun ZoomImage(e: Entry, onZoomed: (Boolean) -> Unit, onTap: () -> Unit) {
    val context = LocalContext.current
    var failure by remember(e) { mutableStateOf<String?>(null) }
    var sharp by remember(e) { mutableStateOf(false) }
    val bitmap by produceState(Images.cached(e), e) {
        try {
            value = Images.full(context, e)
            sharp = true
        } catch (c: CancellationException) {
            throw c
        } catch (t: Throwable) {
            failure = if (t is android.graphics.ImageDecoder.DecodeException) "Dieses Bildformat kann das Handy nicht anzeigen." else friendlyMessage(t)
        }
    }
    var scale by remember(e) { mutableFloatStateOf(1f) }
    var offset by remember(e) { mutableStateOf(Offset.Zero) }
    Box(
        Modifier.fillMaxSize()
            .pointerInput(e) {
                fun limit(o: Offset, s: Float): Offset {
                    val x = size.width * (s - 1) / 2
                    val y = size.height * (s - 1) / 2
                    return Offset(o.x.coerceIn(-x, x), o.y.coerceIn(-y, y))
                }
                awaitEachGesture {
                    awaitFirstDown(requireUnconsumed = false)
                    do {
                        val event = awaitPointerEvent()
                        // Einfaches Wischen bleibt beim Blättern, erst Zoom oder zwei Finger übernimmt das Bild
                        if (event.changes.count { it.pressed } > 1 || scale > 1f) {
                            scale = (scale * event.calculateZoom()).coerceIn(1f, 8f)
                            offset = limit(offset + event.calculatePan(), scale)
                            onZoomed(scale > 1f)
                            event.changes.forEach { if (it.positionChanged()) it.consume() }
                        }
                    } while (event.changes.any { it.pressed })
                }
            }
            .pointerInput(e) {
                detectTapGestures(onTap = { onTap() }, onDoubleTap = {
                    if (scale > 1f) { scale = 1f; offset = Offset.Zero } else scale = 3f
                    onZoomed(scale > 1f)
                })
            },
        Alignment.Center
    ) {
        bitmap?.let {
            Image(it.asImageBitmap(), e.name, Modifier.fillMaxSize().graphicsLayer {
                scaleX = scale; scaleY = scale; translationX = offset.x; translationY = offset.y
            }, contentScale = ContentScale.Fit)
        }
        when {
            failure != null -> Text(failure!!, Modifier.padding(32.dp), Color.White)
            !sharp -> CircularProgressIndicator(Modifier.size(32.dp), Color.White)
        }
    }
}

@OptIn(UnstableApi::class)
@Composable
private fun Video(e: Entry, onBars: (Boolean) -> Unit) {
    val context = LocalContext.current
    var failure by remember(e) { mutableStateOf<String?>(null) }
    val player = remember(e) {
        ExoPlayer.Builder(context)
            .setMediaSourceFactory(DefaultMediaSourceFactory(NasDataSource.Factory(context.applicationContext)))
            .build().apply {
                addListener(object : Player.Listener {
                    override fun onPlayerError(error: PlaybackException) {
                        failure = if (error.errorCode in 2000..2999) friendlyMessage(error.cause ?: error)
                        else "Dieses Videoformat kann das Handy nicht abspielen."
                    }
                })
                setMediaItem(MediaItem.fromUri(android.net.Uri.Builder().scheme("nas").authority("box").path("/" + e.path).build()))
                prepare()
                playWhenReady = true
            }
    }
    DisposableEffect(player) { onDispose { player.release() } }
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { player.pause() }
    Box(Modifier.fillMaxSize(), Alignment.Center) {
        AndroidView({ PlayerView(it).apply {
            setShowNextButton(false)
            setShowPreviousButton(false)
            keepScreenOn = true
            setControllerVisibilityListener(PlayerView.ControllerVisibilityListener { v -> onBars(v == android.view.View.VISIBLE) })
        } }, Modifier.fillMaxSize().navigationBarsPadding(), update = { it.player = player })
        failure?.let { Text(it, Modifier.background(Color.Black).padding(32.dp), Color.White) }
    }
}
