package es.nitakitos.puente

import android.content.ClipboardManager
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch
import java.text.DateFormat
import java.util.Date

class MainActivity : ComponentActivity() {
    private lateinit var prefs: Prefs
    private lateinit var status: TextView
    private lateinit var result: TextView
    private lateinit var permsButton: Button
    private lateinit var syncButton: Button
    private lateinit var permissions: ActivityResultLauncher<Set<String>>
    private var syncing = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)
        permissions = registerForActivityResult(PermissionController.createRequestPermissionResultContract()) {
            refresh()
            sync()
        }

        val ui = Ui(this)
        ui.title("⌚ Nitakitos puente")
        ui.text("Trae de Health Connect tus pasos, sueño, pulso, peso y los entrenos del reloj a Nitakitos (Bienestar → Actividad). Solo los ves tú.", small = true)
        status = ui.card()
        permsButton = ui.button("Dar permisos") { askPermissions() }
        syncButton = ui.button("🔄 Sincronizar ahora", primary = false) { sync() }
        result = ui.text("", small = true)
        ui.button("📋 Pegar código", primary = false) { pasteCode() }
        ui.button("Abrir Health Connect", primary = false) { openHealthConnect() }
        ui.text("Se sincroniza sola cada pocas horas. Si algo no llega, abre esta app y pulsa «Sincronizar ahora».", small = true)
        setContentView(ui.root)

        handle(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handle(intent)
    }

    override fun onResume() {
        super.onResume()
        refresh()
        // Al abrirla, si hace rato que no envía nada, envía.
        if (prefs.connected && System.currentTimeMillis() - prefs.lastOk > 10 * 60_000) sync()
    }

    private fun handle(intent: Intent?) {
        val data: Uri = intent?.data ?: return
        if (data.scheme != "nitakitos-puente" || data.host != "setup") return
        if (prefs.fromUri(data)) {
            Toast.makeText(this, "Conectada como ${prefs.personName}", Toast.LENGTH_LONG).show()
            connected()
        } else {
            Toast.makeText(this, "El enlace no vale: vuelve a pulsar «Conectar» en Nitakitos", Toast.LENGTH_LONG).show()
        }
        setIntent(Intent())
    }

    private fun connected() {
        SyncWorker.schedule(this)
        refresh()
        askPermissions()
    }

    private fun refresh() {
        val hcStatus = HealthConnectClient.getSdkStatus(this)
        val lines = mutableListOf<String>()
        lines += if (prefs.connected) "✓ Conectada como ${prefs.personName}" else "Aún no está conectada.\nAbre Nitakitos → Bienestar → ⌚ Actividad → Conectar."
        when (hcStatus) {
            HealthConnectClient.SDK_AVAILABLE -> {}
            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> lines += "⚠️ Hay que instalar o actualizar Health Connect (botón «Abrir Health Connect»)."
            else -> lines += "⚠️ Este móvil no tiene Health Connect."
        }
        if (prefs.lastOk > 0) lines += "Último envío: ${DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT).format(Date(prefs.lastOk))}"
        status.text = lines.joinToString("\n")
        result.text = prefs.lastResult ?: ""
        if (hcStatus == HealthConnectClient.SDK_AVAILABLE) {
            lifecycleScope.launch {
                val client = HealthConnectClient.getOrCreate(this@MainActivity)
                val granted = client.permissionController.getGrantedPermissions()
                val missing = wanted(client) - granted
                permsButton.text = if (missing.isEmpty()) "✓ Permisos dados" else "Dar permisos"
                syncButton.isEnabled = prefs.connected && !syncing
            }
        }
    }

    private fun wanted(client: HealthConnectClient): Set<String> =
        if (HealthSync.backgroundSupported(client)) HealthSync.PERMISSIONS + HealthSync.BACKGROUND else HealthSync.PERMISSIONS

    private fun askPermissions() {
        if (!HealthSync.available(this)) {
            openHealthConnect()
            return
        }
        permissions.launch(wanted(HealthConnectClient.getOrCreate(this)))
    }

    private fun sync() {
        if (syncing || !prefs.connected) return
        syncing = true
        syncButton.isEnabled = false
        result.text = "Enviando…"
        lifecycleScope.launch {
            val text = try {
                HealthSync.run(this@MainActivity, background = false)
            } catch (e: Exception) {
                "Error: ${e.message}"
            }
            prefs.lastResult = text
            syncing = false
            refresh()
        }
    }

    private fun pasteCode() {
        val clip = (getSystemService(CLIPBOARD_SERVICE) as ClipboardManager).primaryClip?.getItemAt(0)?.text?.toString()
        val input = EditText(this).apply {
            hint = "Código de Nitakitos"
            setText(clip ?: "")
        }
        android.app.AlertDialog.Builder(this)
            .setTitle("Pegar código")
            .setMessage("En Nitakitos → Bienestar → Actividad → Conectar sale un código si esta app no se abre sola.")
            .setView(input)
            .setPositiveButton("Conectar") { _, _ ->
                if (prefs.fromCode(input.text.toString())) {
                    Toast.makeText(this, "Conectada como ${prefs.personName}", Toast.LENGTH_LONG).show()
                    connected()
                } else {
                    Toast.makeText(this, "Ese código no vale", Toast.LENGTH_LONG).show()
                }
            }
            .setNegativeButton("Cancelar", null)
            .show()
    }

    private fun openHealthConnect() {
        val settings = Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS)
        try {
            startActivity(settings)
        } catch (e: Exception) {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=com.google.android.apps.healthdata")))
        }
    }
}
