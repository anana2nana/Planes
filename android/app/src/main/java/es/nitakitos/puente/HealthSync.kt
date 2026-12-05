package es.nitakitos.puente

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.HealthConnectFeatures
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.Period
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlin.reflect.KClass

object HealthSync {
    val READ_TYPES: List<KClass<out Record>> = listOf(
        StepsRecord::class,
        DistanceRecord::class,
        SleepSessionRecord::class,
        RestingHeartRateRecord::class,
        WeightRecord::class,
        ExerciseSessionRecord::class,
    )
    val PERMISSIONS: Set<String> = READ_TYPES.map { HealthPermission.getReadPermission(it) }.toSet()
    const val BACKGROUND = HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND

    private val TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss")

    fun available(context: Context) = HealthConnectClient.getSdkStatus(context) == HealthConnectClient.SDK_AVAILABLE

    fun backgroundSupported(client: HealthConnectClient) =
        client.features.getFeatureStatus(HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND) ==
            HealthConnectFeatures.FEATURE_STATUS_AVAILABLE

    /** Lee lo de los últimos días y lo manda a Nitakitos. Devuelve un texto para enseñar. */
    suspend fun run(context: Context, background: Boolean): String {
        val prefs = Prefs(context)
        if (!prefs.connected) return "Aún no está conectada: abre Nitakitos → Bienestar → Actividad → Conectar."
        if (!available(context)) return "Este móvil no tiene Health Connect listo."
        val client = HealthConnectClient.getOrCreate(context)
        val granted = client.permissionController.getGrantedPermissions()
        if (background && BACKGROUND !in granted) return "Sin permiso para leer en segundo plano: abre la app para sincronizar."
        if (granted.intersect(PERMISSIONS).isEmpty()) return "Faltan los permisos: pulsa «Dar permisos»."
        val has = { t: KClass<out Record> -> HealthPermission.getReadPermission(t) in granted }

        val zone = ZoneId.systemDefault()
        val today = LocalDate.now(zone)
        val nDays = if (prefs.lastOk == 0L) 30L else 10L
        val from = today.minusDays(nDays - 1)
        val startLocal = from.atStartOfDay()
        val endLocal = today.plusDays(1).atStartOfDay()
        val startI = startLocal.atZone(zone).toInstant()
        val endI = endLocal.atZone(zone).toInstant()

        val days = sortedMapOf<String, JSONObject>()
        fun day(d: LocalDate) = days.getOrPut(d.toString()) { JSONObject().put("date", d.toString()) }

        if (has(StepsRecord::class) || has(DistanceRecord::class)) {
            val metrics = buildSet {
                if (has(StepsRecord::class)) add(StepsRecord.COUNT_TOTAL)
                if (has(DistanceRecord::class)) add(DistanceRecord.DISTANCE_TOTAL)
            }
            val groups = client.aggregateGroupByPeriod(
                AggregateGroupByPeriodRequest(metrics, TimeRangeFilter.between(startLocal, endLocal), Period.ofDays(1)),
            )
            for (g in groups) {
                val d = g.startTime.toLocalDate()
                g.result[StepsRecord.COUNT_TOTAL]?.let { day(d).put("steps", it) }
                g.result[DistanceRecord.DISTANCE_TOTAL]?.let { day(d).put("km", Math.round(it.inKilometers * 100) / 100.0) }
            }
        }

        if (has(RestingHeartRateRecord::class)) {
            val byDay = mutableMapOf<LocalDate, MutableList<Long>>()
            for (r in readAll(client, RestingHeartRateRecord::class, startI, endI)) {
                byDay.getOrPut(LocalDateTime.ofInstant(r.time, zone).toLocalDate()) { mutableListOf() }.add(r.beatsPerMinute)
            }
            for ((d, l) in byDay) day(d).put("restingHr", Math.round(l.average()))
        }

        if (has(SleepSessionRecord::class)) {
            // El sueño cuenta para el día en que te despiertas (lo de anoche = hoy).
            val awake = setOf(
                SleepSessionRecord.STAGE_TYPE_AWAKE,
                SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED,
                SleepSessionRecord.STAGE_TYPE_OUT_OF_BED,
            )
            val byDay = mutableMapOf<LocalDate, MutableList<SleepSessionRecord>>()
            for (s in readAll(client, SleepSessionRecord::class, startI.minus(Duration.ofHours(12)), endI)) {
                byDay.getOrPut(LocalDateTime.ofInstant(s.endTime, zone).toLocalDate()) { mutableListOf() }.add(s)
            }
            for ((d, list) in byDay) {
                if (d.isBefore(from)) continue
                val minutes = list.sumOf { s ->
                    val total = Duration.between(s.startTime, s.endTime).toMinutes()
                    total - s.stages.filter { it.stage in awake }.sumOf { Duration.between(it.startTime, it.endTime).toMinutes() }
                }
                val main = list.maxBy { Duration.between(it.startTime, it.endTime) }
                day(d).put("sleepMin", minutes)
                    .put("sleepStart", LocalDateTime.ofInstant(main.startTime, zone).format(TIME))
                    .put("sleepEnd", LocalDateTime.ofInstant(main.endTime, zone).format(TIME))
            }
        }

        val weights = JSONArray()
        if (has(WeightRecord::class)) {
            for (w in readAll(client, WeightRecord::class, startI, endI).sortedBy { it.time }) {
                weights.put(
                    JSONObject()
                        .put("date", LocalDateTime.ofInstant(w.time, zone).toLocalDate().toString())
                        .put("kg", Math.round(w.weight.inKilograms * 10) / 10.0),
                )
            }
        }

        val sessions = JSONArray()
        if (has(ExerciseSessionRecord::class)) {
            for (s in readAll(client, ExerciseSessionRecord::class, startI, endI)) {
                val start = LocalDateTime.ofInstant(s.startTime, zone)
                val o = JSONObject()
                    .put("id", s.metadata.id)
                    .put("start", start.format(TIME))
                    .put("date", start.toLocalDate().toString())
                    .put("minutes", Duration.between(s.startTime, s.endTime).toMinutes())
                    .put("type", typeOf(s.exerciseType))
                s.title?.takeIf { it.isNotBlank() }?.let { o.put("title", it) }
                if (has(DistanceRecord::class)) {
                    val km = client.aggregate(
                        AggregateRequest(setOf(DistanceRecord.DISTANCE_TOTAL), TimeRangeFilter.between(s.startTime, s.endTime)),
                    )[DistanceRecord.DISTANCE_TOTAL]?.inKilometers
                    if (km != null && km > 0.05) o.put("km", Math.round(km * 100) / 100.0)
                }
                sessions.put(o)
            }
        }

        val body = JSONObject()
            .put("person", prefs.person)
            .put("token", prefs.token)
            .put("days", JSONArray(days.values.toList()))
            .put("weights", weights)
            .put("sessions", sessions)
        val (code, text) = post(prefs.url!!, body.toString())
        return when (code) {
            200 -> {
                prefs.lastOk = System.currentTimeMillis()
                val r = JSONObject(text)
                "✓ Enviado: ${r.optInt("days")} días, ${r.optInt("sessions")} entrenos" +
                    (if (r.optInt("weights") > 0) " y ${r.optInt("weights")} pesos" else "")
            }
            401 -> "La conexión ha caducado: vuelve a pulsar «Conectar» en Nitakitos."
            -1 -> "Sin conexión a internet: se intentará más tarde."
            else -> "Nitakitos no ha podido guardarlo (error $code)."
        }
    }

    private suspend fun <T : Record> readAll(client: HealthConnectClient, type: KClass<T>, start: Instant, end: Instant): List<T> {
        val out = mutableListOf<T>()
        var page: String? = null
        do {
            val r = client.readRecords(ReadRecordsRequest(type, TimeRangeFilter.between(start, end), pageToken = page))
            out += r.records
            page = r.pageToken
        } while (page != null && out.size < 5000)
        return out
    }

    private fun typeOf(t: Int): String = when (t) {
        ExerciseSessionRecord.EXERCISE_TYPE_WALKING -> "walking"
        ExerciseSessionRecord.EXERCISE_TYPE_RUNNING, ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL -> "running"
        ExerciseSessionRecord.EXERCISE_TYPE_BIKING, ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY -> "biking"
        ExerciseSessionRecord.EXERCISE_TYPE_ELLIPTICAL, ExerciseSessionRecord.EXERCISE_TYPE_STAIR_CLIMBING_MACHINE -> "elliptical"
        ExerciseSessionRecord.EXERCISE_TYPE_ROWING, ExerciseSessionRecord.EXERCISE_TYPE_ROWING_MACHINE -> "rowing"
        ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_POOL, ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_OPEN_WATER -> "swimming"
        ExerciseSessionRecord.EXERCISE_TYPE_HIKING -> "hiking"
        ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING, ExerciseSessionRecord.EXERCISE_TYPE_WEIGHTLIFTING,
        ExerciseSessionRecord.EXERCISE_TYPE_CALISTHENICS, ExerciseSessionRecord.EXERCISE_TYPE_HIGH_INTENSITY_INTERVAL_TRAINING -> "strength"
        ExerciseSessionRecord.EXERCISE_TYPE_YOGA, ExerciseSessionRecord.EXERCISE_TYPE_PILATES, ExerciseSessionRecord.EXERCISE_TYPE_STRETCHING -> "yoga"
        else -> "other"
    }

    private suspend fun post(url: String, json: String): Pair<Int, String> = withContext(Dispatchers.IO) {
        try {
            val c = URL(url).openConnection() as HttpURLConnection
            c.requestMethod = "POST"
            c.connectTimeout = 15000
            c.readTimeout = 60000
            c.doOutput = true
            c.setRequestProperty("Content-Type", "application/json; charset=utf-8")
            c.outputStream.use { it.write(json.toByteArray()) }
            val code = c.responseCode
            val text = (if (code < 400) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
            c.disconnect()
            code to text
        } catch (e: java.io.IOException) {
            -1 to (e.message ?: "")
        }
    }
}
