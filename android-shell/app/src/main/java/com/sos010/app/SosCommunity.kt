package com.sos010.app

import android.content.Context
import org.json.JSONObject

/**
 * The community this app belongs to. The app of the main community (sos010.com) carries no file; the app of any other
 * community carries assets/sos-community.json, written when its package was made and covered by the package's signature.
 * Everything that is tied to an address reads it from here.
 */
object SosCommunity {
    private const val FILE = "sos-community.json"
    private val TAG_RULE = Regex("^sos-[0-9a-f]{16}$")
    private val HOST_RULE = Regex("^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$")

    private const val MAIN_HOST = "sos010.com"

    @Volatile
    var base: String = BuildConfig.SOS_START_URL.substringBefore("videos.html")
        private set

    @Volatile
    private var host: String = MAIN_HOST

    /** Posts and chat of the community are marked with it; empty in the main community. */
    @Volatile
    var networkTag: String = ""
        private set

    fun init(context: Context) {
        try {
            val text = context.assets.open(FILE).use { it.readBytes().toString(Charsets.UTF_8) }
            apply(text)
        } catch (_: java.io.FileNotFoundException) {
            // the main community
        } catch (err: Exception) {
            SosDebugLog.e("app", "community file: ${err.message}")
        }
    }

    internal fun apply(json: String) {
        val o = JSONObject(json)
        val url = o.getString("url")
        val uri = java.net.URI(url)
        val h = uri.host.orEmpty().lowercase()
        require(uri.scheme == "https" && uri.userInfo == null && uri.port == -1 && uri.query == null && uri.fragment == null) { "address" }
        require(HOST_RULE.matches(h) && url.endsWith("/")) { "address" }
        val tag = o.getString("networkTag")
        require(TAG_RULE.matches(tag)) { "tag" }
        base = url
        host = h
        networkTag = tag
    }

    internal fun reset() {
        base = BuildConfig.SOS_START_URL.substringBefore("videos.html")
        host = MAIN_HOST
        networkTag = ""
    }

    /** The feed of this community, with the version of the app. */
    val startUrl: String
        get() = base + "videos.html" + BuildConfig.SOS_START_URL.substringAfter("videos.html", "")

    fun page(name: String): String = base + name

    /** Exactly this community's address. Only the main community also has addresses under its own domain. */
    fun isOwnHost(value: String?): Boolean {
        val h = value?.lowercase().orEmpty()
        if (h.isEmpty()) return false
        return h == host || (host == MAIN_HOST && h.endsWith(".$MAIN_HOST"))
    }

    fun isMain(): Boolean = host == MAIN_HOST
}
