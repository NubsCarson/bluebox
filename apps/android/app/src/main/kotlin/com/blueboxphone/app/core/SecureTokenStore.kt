package com.blueboxphone.app.core

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.nio.ByteBuffer
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

interface SecureTokenStore {
    fun loadApiKey(): String?
    fun saveApiKey(key: String)
    fun deleteApiKey()
}

interface PreferencesStore {
    fun loadApiBaseUrl(): String?
    fun saveApiBaseUrl(url: String)
    fun loadCallerName(): String?
    fun saveCallerName(name: String)
    fun loadThirdPartyAiConsent(): Boolean
    fun saveThirdPartyAiConsent(consented: Boolean)
}

/**
 * Hardware-backed Android Keystore AES-256-GCM cipher helper used to encrypt
 * API keys and session cookies persisted in private SharedPreferences.
 */
internal class AndroidKeystoreCipher(
    private val keyAlias: String = "com.blueboxphone.app.keystore.v1",
) {
    private val keyStore: KeyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }

    @Synchronized
    private fun getOrCreateKey(): SecretKey {
        (keyStore.getEntry(keyAlias, null) as? KeyStore.SecretKeyEntry)?.secretKey?.let { return it }

        val keyGenerator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        val spec = KeyGenParameterSpec.Builder(
            keyAlias,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        keyGenerator.init(spec)
        return keyGenerator.generateKey()
    }

    fun encrypt(plaintext: String): String {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
        val iv = cipher.iv
        val ciphertext = cipher.doFinal(plaintext.toByteArray(Charsets.UTF_8))
        val payload = ByteBuffer.allocate(4 + iv.size + ciphertext.size)
            .putInt(iv.size)
            .put(iv)
            .put(ciphertext)
            .array()
        return Base64.encodeToString(payload, Base64.NO_WRAP)
    }

    fun decrypt(encoded: String): String? = runCatching {
        val payload = Base64.decode(encoded, Base64.NO_WRAP)
        val buffer = ByteBuffer.wrap(payload)
        val ivLen = buffer.int
        if (ivLen !in 12..32 || ivLen > buffer.remaining()) return null
        val iv = ByteArray(ivLen)
        buffer.get(iv)
        val ciphertext = ByteArray(buffer.remaining())
        buffer.get(ciphertext)
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(128, iv))
        String(cipher.doFinal(ciphertext), Charsets.UTF_8)
    }.getOrNull()

    companion object {
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
    }
}

/**
 * Android Keystore-backed store for persisting Bluebox API keys (`bbx_key_...`)
 * encrypted at rest across app launches.
 */
class KeystoreTokenStore(
    context: Context,
    prefsName: String = "bluebox_secure_auth",
) : SecureTokenStore {
    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences(prefsName, Context.MODE_PRIVATE)
    private val cipher = AndroidKeystoreCipher()

    override fun loadApiKey(): String? {
        val blob = prefs.getString(KEY_API_KEY, null) ?: return null
        return cipher.decrypt(blob)?.trim()?.takeIf { it.isNotEmpty() }
    }

    override fun saveApiKey(key: String) {
        val trimmed = key.trim()
        if (trimmed.isEmpty()) {
            deleteApiKey()
            return
        }
        val encrypted = cipher.encrypt(trimmed)
        prefs.edit().putString(KEY_API_KEY, encrypted).apply()
    }

    override fun deleteApiKey() {
        prefs.edit().remove(KEY_API_KEY).apply()
    }

    companion object {
        private const val KEY_API_KEY = "encrypted_api_key"
    }
}

class AndroidPreferencesStore(
    context: Context,
    prefsName: String = "bluebox_prefs",
) : PreferencesStore {
    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences(prefsName, Context.MODE_PRIVATE)

    override fun loadApiBaseUrl(): String? = prefs.getString(KEY_BASE_URL, null)

    override fun saveApiBaseUrl(url: String) {
        prefs.edit().putString(KEY_BASE_URL, url).apply()
    }

    override fun loadCallerName(): String? = prefs.getString(KEY_CALLER_NAME, null)

    override fun saveCallerName(name: String) {
        prefs.edit().putString(KEY_CALLER_NAME, name).apply()
    }

    override fun loadThirdPartyAiConsent(): Boolean = prefs.getBoolean(KEY_AI_CONSENT_V1, false)

    override fun saveThirdPartyAiConsent(consented: Boolean) {
        prefs.edit().putBoolean(KEY_AI_CONSENT_V1, consented).apply()
    }

    companion object {
        private const val KEY_BASE_URL = "bluebox.apiBaseURL"
        private const val KEY_CALLER_NAME = "bluebox.callerName"
        private const val KEY_AI_CONSENT_V1 = "bluebox.thirdPartyAiConsentV1"
    }
}

/** Thread-safe in-memory token store for deterministic JVM unit testing. */
class InMemoryTokenStore(initialKey: String? = null) : SecureTokenStore {
    @Volatile
    private var key: String? = initialKey?.trim()?.takeIf { it.isNotEmpty() }

    override fun loadApiKey(): String? = key

    override fun saveApiKey(key: String) {
        this.key = key.trim().takeIf { it.isNotEmpty() }
    }

    override fun deleteApiKey() {
        key = null
    }
}

class InMemoryPreferencesStore(
    private var baseUrl: String? = null,
    private var callerName: String? = null,
    private var aiConsent: Boolean = false,
) : PreferencesStore {
    override fun loadApiBaseUrl(): String? = baseUrl
    override fun saveApiBaseUrl(url: String) {
        baseUrl = url
    }

    override fun loadCallerName(): String? = callerName
    override fun saveCallerName(name: String) {
        callerName = name
    }

    override fun loadThirdPartyAiConsent(): Boolean = aiConsent
    override fun saveThirdPartyAiConsent(consented: Boolean) {
        aiConsent = consented
    }
}
