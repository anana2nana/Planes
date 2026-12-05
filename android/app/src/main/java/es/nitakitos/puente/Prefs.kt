package es.nitakitos.puente

import android.content.Context
import android.net.Uri
import android.util.Base64

/** Dónde y con qué llave enviar los datos (se guarda solo en este móvil). */
class Prefs(context: Context) {
    private val sp = context.getSharedPreferences("puente", Context.MODE_PRIVATE)

    var url: String?
        get() = sp.getString("url", null)
        set(v) = sp.edit().putString("url", v).apply()
    var person: String?
        get() = sp.getString("person", null)
        set(v) = sp.edit().putString("person", v).apply()
    var token: String?
        get() = sp.getString("token", null)
        set(v) = sp.edit().putString("token", v).apply()
    var lastOk: Long
        get() = sp.getLong("lastOk", 0L)
        set(v) = sp.edit().putLong("lastOk", v).apply()
    var lastResult: String?
        get() = sp.getString("lastResult", null)
        set(v) = sp.edit().putString("lastResult", v).apply()

    val connected get() = !url.isNullOrBlank() && !person.isNullOrBlank() && !token.isNullOrBlank()
    val personName get() = when (person) { "nita" -> "Nita"; "kitos" -> "Kitos"; else -> "—" }

    /** nitakitos-puente://setup?u=…&p=…&t=… */
    fun fromUri(uri: Uri): Boolean = save(uri.getQueryParameter("u"), uri.getQueryParameter("p"), uri.getQueryParameter("t"))

    /** El código que enseña Nitakitos: base64 de «dirección|persona|token». */
    fun fromCode(code: String): Boolean = try {
        val parts = String(Base64.decode(code.trim(), Base64.DEFAULT)).split("|")
        parts.size == 3 && save(parts[0], parts[1], parts[2])
    } catch (e: IllegalArgumentException) {
        false
    }

    private fun save(u: String?, p: String?, t: String?): Boolean {
        if (u == null || !u.startsWith("https://") || (p != "nita" && p != "kitos") || t == null || t.length < 32) return false
        url = u
        person = p
        token = t
        lastOk = 0L
        lastResult = null
        return true
    }
}
