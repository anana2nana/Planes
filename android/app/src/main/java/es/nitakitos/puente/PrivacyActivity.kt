package es.nitakitos.puente

import android.app.Activity
import android.os.Bundle

/** Lo que Health Connect enseña cuando preguntas para qué se usan tus datos. */
class PrivacyActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val ui = Ui(this)
        ui.title("Para qué se usan tus datos")
        ui.text(
            "Nitakitos puente lee de Health Connect tus pasos, distancia, sueño, pulso en reposo, peso y entrenos " +
                "de los últimos días y los envía a tu cuenta de Nitakitos, la app privada de Nita y Kitos.\n\n" +
                "• Solo los ves tú: ni tu pareja puede verlos.\n" +
                "• No se comparten con nadie más ni se usan para publicidad.\n" +
                "• No escribe nada en Health Connect.\n" +
                "• Puedes quitar los permisos cuando quieras en Health Connect, o desconectarla en Nitakitos → Bienestar → Actividad.",
        )
        ui.button("Entendido") { finish() }
        setContentView(ui.root)
    }
}
