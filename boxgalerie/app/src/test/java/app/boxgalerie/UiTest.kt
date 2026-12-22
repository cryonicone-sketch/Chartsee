package app.boxgalerie

import android.graphics.Bitmap
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.test.core.app.ActivityScenario
import org.junit.Assert.*
import org.junit.Assume.assumeNotNull
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config as RoboConfig
import org.robolectric.annotation.GraphicsMode
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.security.Key
import java.security.KeyStoreSpi
import java.security.Provider
import java.security.SecureRandom
import java.security.Security
import java.security.cert.Certificate
import java.security.spec.AlgorithmParameterSpec
import java.util.Collections
import java.util.Date
import javax.crypto.KeyGeneratorSpi
import javax.crypto.SecretKey
import javax.crypto.spec.SecretKeySpec

/** Bedient die echte Oberfläche gegen den SMB-Testserver, siehe [NasTest]. */
@OptIn(ExperimentalTestApi::class)
@RunWith(RobolectricTestRunner::class)
@RoboConfig(sdk = [34], qualifiers = "w400dp-h800dp-xhdpi")
class UiTest {
    @get:Rule val ui = createEmptyComposeRule()
    private val conf = System.getenv("SMB_TEST")?.split(":")

    @Before fun setup() {
        assumeNotNull(conf)
        Security.addProvider(FakeKeystore())
    }

    private fun wait(text: String) = ui.waitUntilAtLeastOneExists(hasText(text, substring = true), 20_000)
    private fun gone(text: String) = ui.waitUntilDoesNotExist(hasText(text, substring = true), 20_000)

    /** Dialoge und Menüs sind eigene Fenster und fehlen auf den Bildern. */
    private fun ActivityScenario<MainActivity>.shot(name: String) {
        val dir = File(System.getenv("SHOTS") ?: return)
        ui.waitForIdle()
        onActivity { a ->
            val v = a.window.decorView
            val b = Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888)
            v.draw(android.graphics.Canvas(b))
            File(dir, "$name.png").outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 100, it) }
        }
    }

    /** Datei in der Übersicht, mit oder ohne geladenes Vorschaubild. */
    private fun file(name: String) = hasContentDescription(name) or hasText(name)
    private fun waitFile(name: String) = ui.waitUntilAtLeastOneExists(file(name), 20_000)

    /** Meldet sich an und öffnet einen frischen Ordner mit fünf Fotos. */
    private fun inFolder(block: ActivityScenario<MainActivity>.(Nas, String) -> Unit) {
        val (user, pw, share) = conf!!
        val nas = Nas("127.0.0.1", user, pw)
        val name = "ui-${System.nanoTime()}"
        val dir = "$share/$name"
        nas.mkdirs("$dir/Unterordner")
        for (i in 1..5) nas.upload(ByteArrayInputStream(photo(i)), dir, "Foto $i.jpg", 1_700_000_000_000 + i * 1000) {}
        nas.upload(ByteArrayInputStream(ByteArray(3)), dir, "notiz.txt", 0) {}
        try {
            ActivityScenario.launch(MainActivity::class.java).use { app ->
                app.shot("1-einrichtung")
                ui.onNodeWithText("Adresse der FRITZ!Box").performTextReplacement("127.0.0.1")
                ui.onNodeWithText("FRITZ!Box-Benutzer").performTextInput(user)
                ui.onNodeWithText("Kennwort").performTextInput("falsch")
                ui.onNodeWithText("Verbinden").performScrollTo().performClick()
                wait("Anmeldung abgelehnt")
                ui.onNodeWithText("Kennwort").performTextReplacement(pw)
                ui.onNodeWithText("Verbinden").performScrollTo().performClick()
                gone("Startordner")
                gone("Anmeldung abgelehnt")
                wait(share)
                ui.onNodeWithText(share).performClick()
                wait(name)
                ui.onNodeWithText(name).performClick()
                waitFile("Foto 5.jpg")
                ui.onNodeWithText("notiz.txt").assertDoesNotExist()
                app.block(nas, dir)
            }
        } finally {
            nas.delete(Entry(dir, true, 0, 0))
        }
    }

    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Test fun look() = inFolder { _, _ ->
        for (i in 1..5) ui.waitUntilAtLeastOneExists(hasContentDescription("Foto $i.jpg"), 20_000)
        shot("2-ordner")
        ui.onNodeWithContentDescription("Foto 1.jpg").performTouchInput { longClick() }
        ui.onNodeWithContentDescription("Foto 2.jpg").performClick()
        shot("3-auswahl")
        ui.onNodeWithContentDescription("Auswahl aufheben").performClick()
        ui.onNodeWithContentDescription("Foto 5.jpg").performClick()
        ui.waitUntilAtLeastOneExists(hasContentDescription("Diashow"), 20_000)
        shot("4-vollbild")
        ui.onNodeWithContentDescription("Zurück").performClick()
        ui.onNodeWithContentDescription("Diashow").assertDoesNotExist()
    }

    // Eingabefelder in Dialogen hängen in Robolectric mit NATIVE und xhdpi (auch ohne App-Code), daher so
    @GraphicsMode(GraphicsMode.Mode.LEGACY)
    @RoboConfig(sdk = [34], qualifiers = "w320dp-h470dp-mdpi")
    @Test fun edit() = inFolder { nas, dir ->
        ui.onNodeWithContentDescription("Menü").performClick()
        ui.onNodeWithText("Neuer Ordner").performClick()
        ui.onNode(hasSetTextAction()).performTextInput("Neu")
        ui.onNodeWithText("OK").performClick()
        waitFile("Neu")
        assertTrue(nas.exists("$dir/Neu"))

        ui.onNode(file("Foto 5.jpg")).performTouchInput { longClick() }
        ui.onNode(file("Foto 4.jpg")).performClick()
        ui.onNodeWithContentDescription("Mehr").performClick()
        ui.onNodeWithText("Verschieben").performClick()
        ui.onNode(file("Neu")).performClick()
        wait("leer")
        ui.onNodeWithText("Hierher").performClick()
        waitFile("Foto 5.jpg")
        gone("verschoben")
        assertEquals(setOf("Foto 5.jpg", "Foto 4.jpg"), nas.list("$dir/Neu").map { it.name }.toSet())

        ui.onNode(file("Foto 5.jpg")).performTouchInput { longClick() }
        ui.onNodeWithContentDescription("Mehr").performClick()
        ui.onNodeWithText("Umbenennen").performClick()
        ui.onNode(hasSetTextAction()).performTextReplacement("Strand.jpg")
        ui.onNodeWithText("OK").performClick()
        waitFile("Strand.jpg")
        gone("umbenannt")

        // Löschen fragt erst nach
        ui.onNode(file("Strand.jpg")).performTouchInput { longClick() }
        ui.onNodeWithContentDescription("Löschen").performClick()
        assertTrue(nas.exists("$dir/Neu/Strand.jpg"))
        ui.onNodeWithText("Löschen").performClick()
        ui.waitUntilDoesNotExist(file("Strand.jpg"), 20_000)
        assertFalse(nas.exists("$dir/Neu/Strand.jpg"))
        assertTrue(nas.exists("$dir/Neu/Foto 4.jpg"))
    }

    private fun photo(i: Int): ByteArray {
        val b = Bitmap.createBitmap(1200, 800, Bitmap.Config.ARGB_8888)
        android.graphics.Canvas(b).apply {
            drawColor(android.graphics.Color.HSVToColor(floatArrayOf(i * 60f, .6f, .9f)))
            drawCircle(600f, 400f, 60f * i, android.graphics.Paint().apply { color = -1; isAntiAlias = true })
        }
        return ByteArrayOutputStream().also { b.compress(Bitmap.CompressFormat.JPEG, 90, it) }.toByteArray()
    }
}

/** Den Android-Keystore gibt es auf dem PC nicht. */
class FakeKeystore : Provider("AndroidKeyStore", 1.0, "Test") {
    init {
        put("KeyStore.AndroidKeyStore", Store::class.java.name)
        put("KeyGenerator.AES", Gen::class.java.name)
    }

    class Gen : KeyGeneratorSpi() {
        override fun engineInit(random: SecureRandom?) {}
        override fun engineInit(params: AlgorithmParameterSpec?, random: SecureRandom?) {}
        override fun engineInit(size: Int, random: SecureRandom?) {}
        override fun engineGenerateKey(): SecretKey = SecretKeySpec(ByteArray(32) { 7 }, "AES").also { key = it }
    }

    class Store : KeyStoreSpi() {
        override fun engineGetKey(alias: String?, password: CharArray?): Key? = key
        override fun engineGetCertificateChain(alias: String?): Array<Certificate>? = null
        override fun engineGetCertificate(alias: String?): Certificate? = null
        override fun engineGetCreationDate(alias: String?): Date? = null
        override fun engineSetKeyEntry(alias: String?, k: Key?, password: CharArray?, chain: Array<out Certificate>?) {}
        override fun engineSetKeyEntry(alias: String?, k: ByteArray?, chain: Array<out Certificate>?) {}
        override fun engineSetCertificateEntry(alias: String?, cert: Certificate?) {}
        override fun engineDeleteEntry(alias: String?) {}
        override fun engineAliases() = Collections.emptyEnumeration<String>()
        override fun engineContainsAlias(alias: String?) = key != null
        override fun engineSize() = 0
        override fun engineIsKeyEntry(alias: String?) = true
        override fun engineIsCertificateEntry(alias: String?) = false
        override fun engineGetCertificateAlias(cert: Certificate?): String? = null
        override fun engineStore(stream: OutputStream?, password: CharArray?) {}
        override fun engineLoad(stream: InputStream?, password: CharArray?) {}
    }

    companion object { var key: SecretKey? = null }
}
