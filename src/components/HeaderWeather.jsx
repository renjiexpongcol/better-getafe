import { requestWeather } from '../services/weatherClient.js'
import { useEffect, useState } from 'react'
import { Cloud, CloudFog, CloudLightning, CloudMoon, CloudRain, CloudSun, Droplets, Moon, Snowflake, Sun, Thermometer, Wind } from 'lucide-react'

function condition(code, isDay) {
  if (code === 0) return [isDay ? 'Clear skies' : 'Clear night', isDay ? Sun : Moon]
  if (code === 1 || code === 2) return ['Partly cloudy', isDay ? CloudSun : CloudMoon]
  if (code === 3) return ['Overcast', Cloud]
  if ([45, 48].includes(code)) return ['Foggy', CloudFog]
  if ([51, 53, 55, 56, 57].includes(code)) return ['Drizzle', CloudRain]
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return ['Rain', CloudRain]
  if ([71, 73, 75, 77, 85, 86].includes(code)) return ['Snow', Snowflake]
  if ([95, 96, 99].includes(code)) return ['Thunderstorms', CloudLightning]
  return ['Current temperature', Thermometer]
}

function daylight(current, timezone) {
  if (typeof current?.isDay === 'boolean') return current.isDay
  const time = Number(current?.modelValidAt ?? current?.observationTime)
  const sunrise = Number(current?.sunrise)
  const sunset = Number(current?.sunset)
  if (Number.isFinite(time) && Number.isFinite(sunrise) && Number.isFinite(sunset) && sunset > sunrise) return time >= sunrise && time < sunset
  if (!Number.isFinite(time)) return true
  try {
    const hour = Number(new Intl.DateTimeFormat('en-PH', { timeZone: timezone || 'Asia/Manila', hour: '2-digit', hourCycle: 'h23' }).format(new Date(time * 1000)))
    return hour >= 6 && hour < 18
  } catch { return true }
}

export function useHeaderWeather() {
  const [weather, setWeather] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    let controller
    const load = async () => {
      if (!active) return
      controller?.abort()
      controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 12000)
      try {
        const data = await requestWeather('current', { signal: controller.signal })
        const current = data?.current
        if (!Number.isFinite(current?.temperature) || (data.stale && Date.now() / 1000 - data.fetchedAt > 7200)) throw new Error('Weather unavailable')
        if (active) setWeather({ ...data, stale: Boolean(data.stale || Date.now() / 1000 - data.fetchedAt > 5 * 60) })
      } catch { /* A reload retries the initial weather request. */ } finally {
        clearTimeout(timeout)
        if (active) setLoading(false)
      }
    }
    load()
    return () => { active = false; controller?.abort() }
  }, [])

  const current = weather?.current
  const [description, WeatherIcon] = condition(current?.code, current ? daylight(current, weather?.location?.timezone) : true)
  return weather ? [
    { icon: WeatherIcon, text: `${Math.round(current.temperature)}°C ${description}` },
    Number.isFinite(current.precipitationProbability) && { icon: CloudRain, text: `${Math.round(current.precipitationProbability)}% rain chance` },
    Number.isFinite(current.feelsLike) && { icon: Thermometer, text: `Feels like ${Math.round(current.feelsLike)}°C` },
    Number.isFinite(current.humidity) && { icon: Droplets, text: `Humidity ${Math.round(current.humidity)}%` },
    Number.isFinite(current.windSpeed) && { icon: Wind, text: `Wind ${Math.round(current.windSpeed * 3.6)} km/h` },
  ].filter(Boolean) : [{ icon: CloudSun, text: loading ? 'Loading…' : 'Unavailable' }]

}
