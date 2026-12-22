package app.boxgalerie

import org.junit.Assert.*
import org.junit.Assume.assumeNotNull
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.IOException
import java.net.InetAddress
import kotlin.random.Random

class PureTest {
    @Test fun numbering() {
        assertEquals("a.jpg", numbered("a.jpg", 0))
        assertEquals("a (2).jpg", numbered("a.jpg", 2))
        assertEquals("ohne (1)", numbered("ohne", 1))
    }

    @Test fun names() {
        assertNull(nameError("Urlaub #1 äöü"))
        assertNotNull(nameError("a/b"))
        assertNotNull(nameError("  "))
        assertEquals("a_b_.jpg", safeName("a:b?.jpg"))
    }

    @Test fun onlyHomeNetwork() {
        for (a in listOf("192.168.178.1", "10.0.0.1", "172.16.0.1", "fd00::1", "fe80::1")) assertTrue(a, isLocal(InetAddress.getByName(a)))
        for (a in listOf("8.8.8.8", "45.76.93.104", "2001:db8::1")) assertFalse(a, isLocal(InetAddress.getByName(a)))
    }

    @Test fun filterAndSort() {
        val all = listOf(Entry("s/b.jpg", false, 1, 10), Entry("s/a.mp4", false, 9, 20), Entry("s/x.txt", false, 5, 30), Entry("s/Z", true, 0, 0))
        assertEquals(listOf("Z", "a.mp4", "b.jpg"), visible(all, Filter.MEDIA, Sort.NEWEST, "").map { it.name })
        assertEquals(listOf("Z", "b.jpg"), visible(all, Filter.IMAGES, Sort.NAME, "").map { it.name })
        assertEquals(listOf("a.mp4"), visible(all, Filter.ALL, Sort.NAME, "A.M").map { it.name })
    }
}

/** Läuft nur mit SMB-Testserver: SMB_TEST=benutzer:kennwort:freigabe (auf 127.0.0.1:445). */
class NasTest {
    private val conf = System.getenv("SMB_TEST")?.split(":")

    private fun up(nas: Nas, dir: String, name: String, data: ByteArray, time: Long = 0) =
        nas.upload(ByteArrayInputStream(data), dir, name, time) {}

    @Test fun everything() {
        assumeNotNull(conf)
        val (user, pw, share) = conf!!
        val nas = Nas("127.0.0.1", user, pw)
        assertTrue(nas.list("").any { it.path == share && it.isDir })
        assertTrue(nas.list("").none { it.name.endsWith("$") })

        val dir = "$share/test-${System.nanoTime()}"
        nas.mkdirs("$dir/2026-01")
        val data = Random(1).nextBytes(3_000_000)
        val odd = "Über #1 100%20 & 😀.jpg"
        assertEquals("$dir/$odd", up(nas, dir, odd, data, 1_600_000_000_000))
        val e = nas.list(dir).single { !it.isDir }
        assertEquals(Entry("$dir/$odd", false, 3_000_000, 1_600_000_000_000), e)
        assertArrayEquals(data, nas.openInput(e.path).use { it.readBytes() })

        // Gleicher Name überschreibt nie
        assertEquals("$dir/Über #1 100%20 & 😀 (1).jpg", up(nas, dir, odd, ByteArray(5)))
        assertEquals(3_000_000L, nas.sizeOrNull(e.path))

        NasReader(nas, e.path).use { r ->
            val b = ByteArray(1000)
            for (pos in listOf(0, 2_500_000, 262_100, 100, 2_999_500)) {
                val n = r.readAt(pos.toLong(), b, 0, 1000)
                assertTrue(n > 0)
                assertArrayEquals(data.copyOfRange(pos, pos + n), b.copyOf(n))
            }
            assertEquals(-1, r.readAt(3_000_000, b, 0, 1))
        }

        // Abbruch hinterlässt nichts, auch keine Teildatei
        val before = nas.list(dir).size
        assertThrows(IOException::class.java) {
            nas.upload(ByteArrayInputStream(data), dir, "halb.jpg", 0) { throw IOException("stopp") }
        }
        assertEquals(before, nas.list(dir).size)
        System.getenv("SMB_TEST_ROOT")?.let { root ->
            val local = java.io.File(root, dir.substringAfter('/')).list()!!
            assertTrue(local.joinToString(), local.none { it.endsWith(".part") })
        }

        nas.move(e, "$dir/2026-01/neu.jpg")
        assertEquals(listOf("neu.jpg"), nas.list("$dir/2026-01").map { it.name })
        // Verschieben überschreibt nicht
        up(nas, dir, "neu.jpg", ByteArray(7))
        val clash = assertThrows(Exception::class.java) { nas.move(Entry("$dir/neu.jpg", false, 7, 0), "$dir/2026-01/neu.jpg") }
        assertEquals("Eine Datei mit diesem Namen gibt es schon.", friendlyMessage(clash))
        assertEquals(3_000_000L, nas.sizeOrNull("$dir/2026-01/neu.jpg"))
        nas.move(Entry("$dir/2026-01", true, 0, 0), "$dir/Januar")
        assertTrue(nas.exists("$dir/Januar/neu.jpg"))

        val missing = assertThrows(Exception::class.java) { nas.list("$dir/fehlt") }
        assertEquals("Ordner oder Datei wurde nicht gefunden.", friendlyMessage(missing))
        nas.delete(Entry(dir, true, 0, 0))
        assertFalse(nas.exists(dir))
    }

    @Test fun wrongPassword() {
        assumeNotNull(conf)
        val e = assertThrows(Exception::class.java) { Nas("127.0.0.1", conf!![0], "falsch").list(conf[2]) }
        assertTrue(friendlyMessage(e), friendlyMessage(e).startsWith("Anmeldung abgelehnt"))
    }
}
