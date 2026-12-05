package es.nitakitos.puente

import android.content.Context
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/** Pantallas sencillas sin XML: una columna con títulos, textos y botones. */
class Ui(private val context: Context) {
    private val dp = context.resources.displayMetrics.density
    private fun px(v: Int) = (v * dp).toInt()
    private val ink = context.getColor(R.color.ink)
    private val muted = context.getColor(R.color.muted)
    val column = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(px(20), px(48), px(20), px(32))
    }
    val root = ScrollView(context).apply {
        addView(column)
        fitsSystemWindows = true
    }

    fun title(t: String) = TextView(context).apply {
        text = t
        textSize = 24f
        setTypeface(typeface, Typeface.BOLD)
        setTextColor(ink)
        setPadding(0, 0, 0, px(8))
        column.addView(this)
    }

    fun text(t: String, small: Boolean = false) = TextView(context).apply {
        text = t
        textSize = if (small) 13f else 16f
        setTextColor(if (small) muted else ink)
        setLineSpacing(0f, 1.15f)
        setPadding(0, px(6), 0, px(6))
        column.addView(this)
    }

    fun card(): TextView = TextView(context).apply {
        textSize = 16f
        setTextColor(ink)
        setLineSpacing(0f, 1.2f)
        setPadding(px(16), px(14), px(16), px(14))
        background = GradientDrawable().apply {
            cornerRadius = px(20).toFloat()
            setColor(context.getColor(R.color.card))
        }
        column.addView(this, LinearLayout.LayoutParams(-1, -2).apply { setMargins(0, px(8), 0, px(8)) })
    }

    fun button(t: String, primary: Boolean = true, onClick: (View) -> Unit): Button = Button(context).apply {
        text = t
        isAllCaps = false
        textSize = 16f
        setTypeface(typeface, Typeface.BOLD)
        gravity = Gravity.CENTER
        setTextColor(if (primary) context.getColor(R.color.cream) else ink)
        background = GradientDrawable().apply {
            cornerRadius = px(18).toFloat()
            setColor(if (primary) ink else 0xFFEDE7E0.toInt())
        }
        stateListAnimator = null
        setOnClickListener(onClick)
        column.addView(this, LinearLayout.LayoutParams(-1, px(52)).apply { setMargins(0, px(6), 0, px(6)) })
    }
}
