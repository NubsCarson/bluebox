package com.blueboxphone.app.core

import android.content.Context
import android.content.SharedPreferences
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl

interface SessionCookieStore {
    fun hasCookiesForHost(host: String): Boolean
    fun clearHostCookies(host: String)
    fun clearAll()
}

@Serializable
private data class StoredCookie(
    val name: String,
    val value: String,
    val expiresAt: Long,
    val domain: String,
    val path: String,
    val secure: Boolean,
    val httpOnly: Boolean,
    val hostOnly: Boolean,
    val persistent: Boolean,
) {
    fun toOkHttpCookie(): Cookie? = runCatching {
        Cookie.Builder()
            .name(name)
            .value(value)
            .expiresAt(expiresAt)
            .path(path)
            .apply {
                if (hostOnly) hostOnlyDomain(domain) else domain(domain)
                if (secure) secure()
                if (httpOnly) httpOnly()
            }
            .build()
    }.getOrNull()

    companion object {
        fun from(cookie: Cookie): StoredCookie = StoredCookie(
            name = cookie.name,
            value = cookie.value,
            expiresAt = cookie.expiresAt,
            domain = cookie.domain,
            path = cookie.path,
            secure = cookie.secure,
            httpOnly = cookie.httpOnly,
            hostOnly = cookie.hostOnly,
            persistent = cookie.persistent,
        )
    }
}

/**
 * Keystore-encrypted persistent OkHttp [CookieJar] so Email Sign-In
 * (`__Host-bluebox` session cookie) survives app restarts and is wiped cleanly on Sign Out.
 */
class EncryptedPersistentCookieJar(
    context: Context,
    prefsName: String = "bluebox_secure_cookies",
) : CookieJar, SessionCookieStore {
    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences(prefsName, Context.MODE_PRIVATE)
    private val cipher = AndroidKeystoreCipher()
    private val lock = Any()
    private val cookies: MutableList<Cookie> = mutableListOf()

    init {
        loadPersisted()
    }

    override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
        if (cookies.isEmpty()) return
        val now = System.currentTimeMillis()
        synchronized(lock) {
            for (incoming in cookies) {
                this.cookies.removeAll { existing ->
                    existing.name == incoming.name &&
                        existing.domain.equals(incoming.domain, ignoreCase = true) &&
                        existing.path == incoming.path
                }
                if (incoming.expiresAt > now && incoming.value.isNotEmpty()) {
                    this.cookies.add(incoming)
                }
            }
            persistLocked()
        }
    }

    override fun loadForRequest(url: HttpUrl): List<Cookie> {
        val now = System.currentTimeMillis()
        synchronized(lock) {
            val expiredRemoved = cookies.removeAll { it.expiresAt <= now }
            if (expiredRemoved) {
                persistLocked()
            }
            return cookies.filter { it.matches(url) }
        }
    }

    override fun hasCookiesForHost(host: String): Boolean {
        val normalizedHost = host.lowercase()
        val now = System.currentTimeMillis()
        synchronized(lock) {
            return cookies.any { cookie ->
                cookie.expiresAt > now && run {
                    val domain = cookie.domain.trimStart('.').lowercase()
                    domain == normalizedHost || normalizedHost.endsWith(".$domain")
                }
            }
        }
    }

    override fun clearHostCookies(host: String) {
        val normalizedHost = host.lowercase()
        synchronized(lock) {
            val changed = cookies.removeAll { cookie ->
                val domain = cookie.domain.trimStart('.').lowercase()
                domain == normalizedHost || normalizedHost.endsWith(".$domain")
            }
            if (changed) {
                persistLocked()
            }
        }
    }

    override fun clearAll() {
        synchronized(lock) {
            cookies.clear()
            prefs.edit().remove(KEY_COOKIES).apply()
        }
    }

    private fun loadPersisted() {
        val encrypted = prefs.getString(KEY_COOKIES, null) ?: return
        val decrypted = cipher.decrypt(encrypted) ?: return
        val parsed = runCatching {
            BlueboxJson.decodeFromString<List<StoredCookie>>(decrypted)
        }.getOrNull() ?: return
        val now = System.currentTimeMillis()
        synchronized(lock) {
            cookies.clear()
            parsed.mapNotNull { it.toOkHttpCookie() }
                .filter { it.expiresAt > now }
                .forEach { cookies.add(it) }
        }
    }

    private fun persistLocked() {
        val serializable = cookies.map { StoredCookie.from(it) }
        val encoded = BlueboxJson.encodeToString(serializable)
        val encrypted = cipher.encrypt(encoded)
        prefs.edit().putString(KEY_COOKIES, encrypted).apply()
    }

    companion object {
        private const val KEY_COOKIES = "encrypted_cookies_v1"
    }
}

class InMemoryCookieStore(
    private val initialHostsWithCookies: MutableSet<String> = mutableSetOf(),
) : SessionCookieStore {
    val clearedHosts: MutableList<String> = mutableListOf()
    var clearedAllCount: Int = 0

    override fun hasCookiesForHost(host: String): Boolean =
        initialHostsWithCookies.any { it.equals(host, ignoreCase = true) }

    override fun clearHostCookies(host: String) {
        clearedHosts.add(host)
        initialHostsWithCookies.removeAll { it.equals(host, ignoreCase = true) }
    }

    override fun clearAll() {
        clearedAllCount += 1
        initialHostsWithCookies.clear()
    }
}
