package app.boxgalerie

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.net.Inet4Address
import java.net.InetAddress
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

data class Config(val host: String, val user: String, val password: String, val startDir: String)

/** Zugangsdaten; das Kennwort liegt mit einem Schlüssel aus dem Android-Keystore verschlüsselt. */
class ConfigStore(context: Context) {
    private val prefs = context.getSharedPreferences("config", Context.MODE_PRIVATE)

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(
                KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .build()
            )
            generateKey()
        }
    }

    fun load(): Config? {
        val host = prefs.getString("host", null) ?: return null
        val password = runCatching {
            val raw = Base64.decode(prefs.getString("pw", ""), Base64.NO_WRAP)
            Cipher.getInstance(MODE).run {
                init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, raw, 0, 12))
                String(doFinal(raw, 12, raw.size - 12))
            }
        }.getOrNull() ?: return null
        return Config(host, prefs.getString("user", "")!!, password, prefs.getString("start", "")!!)
    }

    fun save(c: Config) {
        val raw = Cipher.getInstance(MODE).run {
            init(Cipher.ENCRYPT_MODE, key())
            iv + doFinal(c.password.toByteArray())
        }
        prefs.edit().putString("host", c.host).putString("user", c.user).putString("start", c.startDir)
            .putString("pw", Base64.encodeToString(raw, Base64.NO_WRAP)).apply()
    }

    fun clear() = prefs.edit().clear().apply()

    private companion object {
        const val ALIAS = "boxgalerie"
        const val MODE = "AES/GCM/NoPadding"
    }
}

/** Hält die eine Verbindung zur FRITZ!Box, die Oberfläche und Übertragungen gemeinsam nutzen. */
object Session {
    private var config: Config? = null
    private var nas: Nas? = null

    @Synchronized
    fun nas(context: Context): Nas {
        val c = config ?: ConfigStore(context).load() ?: throw java.io.IOException("Keine FRITZ!Box eingerichtet.")
        config = c
        return nas ?: connect(context, c).also { nas = it }
    }

    fun connect(context: Context, c: Config) = Nas(resolve(context, c.host), c.user, c.password)

    @Synchronized
    fun use(c: Config?, n: Nas?) { config = c; nas = n }

    /** Beim nächsten Zugriff Adresse neu auflösen, z. B. nach einem WLAN-Wechsel. */
    @Synchronized
    fun reset() { nas = null }

    /**
     * "fritz.box" ist auch eine echte Internet-Domain. Mit "Privates DNS" landet das Handy dort statt bei der
     * Box, darum gelten nur Adressen im Heimnetz; sonst wird der Router des WLANs genommen.
     */
    private fun resolve(context: Context, host: String): String {
        val found = runCatching { InetAddress.getAllByName(host).toList() }.getOrDefault(emptyList()).filter(::isLocal)
        (found.firstOrNull { it is Inet4Address } ?: found.firstOrNull())?.let { return it.hostAddress!! }
        if (host.equals("fritz.box", true)) gateway(context)?.let { return it }
        throw NotLocalException(host)
    }

    @Suppress("DEPRECATION")
    private fun gateway(context: Context): String? {
        val cm = context.getSystemService(ConnectivityManager::class.java)
        return cm.allNetworks.filter {
            val caps = cm.getNetworkCapabilities(it)
            caps != null && !caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN) &&
                (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))
        }.firstNotNullOfOrNull { net ->
            cm.getLinkProperties(net)?.routes?.firstOrNull { it.isDefaultRoute && it.gateway is Inet4Address }
                ?.gateway?.takeIf(::isLocal)?.hostAddress
        }
    }
}
