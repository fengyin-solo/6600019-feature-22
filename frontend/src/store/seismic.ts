import { ref, watch } from 'vue'
import { defineStore } from 'pinia'
import type { WaveformData, PhasePick, Station, SeismicEvent, EventStationData } from '../types'

const STORAGE_KEY = 'seismic_waveform_state_v1'

interface PersistedState {
  selectedEventId: string | null
  selectedStationId: string | null
  staWindow: number
  ltaWindow: number
  threshold: number
}

export const useSeismicStore = defineStore('seismic', () => {
  const waveform = ref<WaveformData | null>(null)
  const picks = ref<PhasePick[]>([])
  const selectedStation = ref<Station | null>(null)
  const selectedEvent = ref<SeismicEvent | null>(null)
  const staWindow = ref(1.0)
  const ltaWindow = ref(10.0)
  const threshold = ref(3.5)
  const isLoading = ref(false)

  const events = ref<SeismicEvent[]>([
    { id: '1', magnitude: 4.2, depth: 12.5, originTime: '2025-01-15T08:23:41Z', location: '四川雅安', stationIds: ['STA01', 'STA03'] },
    { id: '2', magnitude: 3.8, depth: 8.3, originTime: '2025-01-14T14:12:05Z', location: '云南大理', stationIds: ['STA02', 'STA03'] },
    { id: '3', magnitude: 5.1, depth: 25.0, originTime: '2025-01-13T02:45:33Z', location: '台湾花莲', stationIds: ['STA01', 'STA02', 'STA03', 'STA04'] },
  ])

  const stations = ref<Station[]>([
    { id: 'STA01', name: 'BJI', latitude: 39.9, longitude: 116.4, elevation: 45 },
    { id: 'STA02', name: 'SSE', latitude: 31.2, longitude: 121.5, elevation: 10 },
    { id: 'STA03', name: 'KMI', latitude: 25.0, longitude: 102.7, elevation: 1890 },
    { id: 'STA04', name: 'HIA', latitude: 49.3, longitude: 119.7, elevation: 610 },
  ])

  const eventStationCache = new Map<string, EventStationData>()

  function saveState() {
    if (typeof localStorage === 'undefined') return
    const state: PersistedState = {
      selectedEventId: selectedEvent.value?.id || null,
      selectedStationId: selectedStation.value?.id || null,
      staWindow: staWindow.value,
      ltaWindow: ltaWindow.value,
      threshold: threshold.value,
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    } catch (e) {
      console.warn('Failed to save state to localStorage:', e)
    }
  }

  function restoreState() {
    if (typeof localStorage === 'undefined') return
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      if (!saved) return
      const state: PersistedState = JSON.parse(saved)

      staWindow.value = typeof state.staWindow === 'number' ? state.staWindow : 1.0
      ltaWindow.value = typeof state.ltaWindow === 'number' ? state.ltaWindow : 10.0
      threshold.value = typeof state.threshold === 'number' ? state.threshold : 3.5

      if (state.selectedEventId) {
        const event = events.value.find(e => e.id === state.selectedEventId)
        if (event) {
          selectedEvent.value = event
          filteredStations.value = stations.value.filter(s => event.stationIds.includes(s.id))

          const stationId = state.selectedStationId || filteredStations.value[0]?.id
          if (stationId) {
            const station = filteredStations.value.find(s => s.id === stationId) || filteredStations.value[0]
            if (station) {
              selectedStation.value = station
              const data = generateEventStationData(event, station)
              waveform.value = data.waveform
              picks.value = [...data.picks]
            }
          }
        }
      } else if (state.selectedStationId) {
        const station = stations.value.find(s => s.id === state.selectedStationId)
        if (station) {
          selectedStation.value = station
          filteredStations.value = [...stations.value]
          waveform.value = generateMockWaveform()
          picks.value = [
            { id: 'p1', type: 'P', time: 10.2, confidence: 0.92, method: 'STA/LTA' },
            { id: 'p2', type: 'S', time: 22.5, confidence: 0.88, method: 'STA/LTA' },
          ]
        }
      }
    } catch (e) {
      console.warn('Failed to restore state from localStorage:', e)
    }
  }

  function getEventStationKey(eventId: string, stationId: string): string {
    return `${eventId}_${stationId}`
  }

  function seededRandom(seed: number) {
    let s = seed
    return () => {
      s = (s * 9301 + 49297) % 233280
      return s / 233280
    }
  }

  function hashString(str: string): number {
    let hash = 0
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i)
      hash = ((hash << 5) - hash) + char
      hash = hash & hash
    }
    return Math.abs(hash) || 1
  }

  function generateEventStationWaveform(event: SeismicEvent, station: Station): WaveformData {
    const sr = 100
    const duration = 60
    const n = sr * duration
    const time = Array.from({ length: n }, (_, i) => i / sr)
    const bhz: number[] = [], bhn: number[] = [], bhe: number[] = []

    const seed = hashString(event.id + station.id)
    const rand = seededRandom(seed)

    const dLat = event.depth > 20 ? station.latitude - 25 : station.latitude - 30
    const dLon = station.longitude - 105
    const dist = Math.sqrt(dLat * dLat + dLon * dLon)
    const pArrival = 5 + dist * 0.3 + rand() * 2
    const sArrival = pArrival + 8 + dist * 0.2 + rand() * 3
    const magFactor = 0.5 + event.magnitude * 0.3
    const depthFactor = event.depth > 20 ? 0.7 : 1.0

    for (let i = 0; i < n; i++) {
      const t = time[i]
      let vz = (rand() - 0.5) * 0.02
      let ns = (rand() - 0.5) * 0.02
      let ew = (rand() - 0.5) * 0.02

      const pWidth = 8 + rand() * 4
      const pAmp = 0.8 * magFactor * depthFactor
      if (t > pArrival && t < pArrival + pWidth) {
        const pCenter = pArrival + pWidth / 2
        const amp = pAmp * Math.exp(-(t - pCenter) * (t - pCenter) / (pWidth * pWidth / 4))
        const freq = 6 + rand() * 4
        vz += amp * Math.sin(2 * Math.PI * freq * t)
        ns += amp * 0.3 * Math.sin(2 * Math.PI * freq * t + 0.5)
        ew += amp * 0.3 * Math.sin(2 * Math.PI * freq * t + 1.0)
      }

      const sWidth = 18 + rand() * 6
      const sAmp = 1.5 * magFactor * depthFactor
      if (t > sArrival && t < sArrival + sWidth) {
        const sCenter = sArrival + sWidth / 2
        const amp = sAmp * Math.exp(-(t - sCenter) * (t - sCenter) / (sWidth * sWidth / 3))
        const freq = 3 + rand() * 2
        vz += amp * 0.4 * Math.sin(2 * Math.PI * freq * t)
        ns += amp * Math.sin(2 * Math.PI * freq * t + 0.3)
        ew += amp * Math.sin(2 * Math.PI * freq * t + 0.8)
      }

      const surfStart = sArrival + 10
      const surfWidth = 20 + rand() * 5
      const surfAmp = 2.0 * magFactor * depthFactor
      if (t > surfStart && t < surfStart + surfWidth) {
        const surfCenter = surfStart + surfWidth / 2
        const amp = surfAmp * Math.exp(-(t - surfCenter) * (t - surfCenter) / (surfWidth * surfWidth / 3))
        const freq = 1 + rand() * 1
        vz += amp * Math.sin(2 * Math.PI * freq * t)
        ns += amp * Math.sin(2 * Math.PI * freq * t + 0.4)
        ew += amp * Math.sin(2 * Math.PI * freq * t + 0.9)
      }

      bhz.push(vz)
      bhn.push(ns)
      bhe.push(ew)
    }

    return { time, bhz, bhn, bhe, samplingRate: sr }
  }

  function generateEventStationData(event: SeismicEvent, station: Station): EventStationData {
    const key = getEventStationKey(event.id, station.id)
    const cached = eventStationCache.get(key)
    if (cached) return cached

    const wf = generateEventStationWaveform(event, station)
    const seed = hashString(key)
    const rand = seededRandom(seed)

    const dLat = event.depth > 20 ? station.latitude - 25 : station.latitude - 30
    const dLon = station.longitude - 105
    const dist = Math.sqrt(dLat * dLat + dLon * dLon)
    const pArrival = 5 + dist * 0.3 + rand() * 2
    const sArrival = pArrival + 8 + dist * 0.2 + rand() * 3

    const stationPicks: PhasePick[] = [
      {
        id: `p_${key}_P`,
        type: 'P',
        time: pArrival + 0.2,
        confidence: 0.85 + rand() * 0.1,
        method: 'STA/LTA'
      },
      {
        id: `p_${key}_S`,
        type: 'S',
        time: sArrival + 0.5,
        confidence: 0.80 + rand() * 0.1,
        method: 'STA/LTA'
      }
    ]

    const data: EventStationData = { waveform: wf, picks: stationPicks }
    eventStationCache.set(key, data)
    return data
  }

  const filteredStations = ref<Station[]>([...stations.value])

  function selectEvent(event: SeismicEvent | null) {
    selectedEvent.value = event

    if (!event) {
      filteredStations.value = [...stations.value]
      selectedStation.value = null
      waveform.value = null
      picks.value = []
      saveState()
      return
    }

    filteredStations.value = stations.value.filter(s => event.stationIds.includes(s.id))

    if (filteredStations.value.length > 0) {
      const firstStation = filteredStations.value[0]
      selectStation(firstStation)
    } else {
      selectedStation.value = null
      waveform.value = null
      picks.value = []
      saveState()
    }
  }

  function selectStation(station: Station) {
    selectedStation.value = station

    if (!selectedEvent.value) {
      waveform.value = generateMockWaveform()
      picks.value = [
        { id: 'p1', type: 'P', time: 10.2, confidence: 0.92, method: 'STA/LTA' },
        { id: 'p2', type: 'S', time: 22.5, confidence: 0.88, method: 'STA/LTA' },
      ]
      saveState()
      return
    }

    const data = generateEventStationData(selectedEvent.value, station)
    waveform.value = data.waveform
    picks.value = [...data.picks]
    saveState()
  }

  function generateMockWaveform(): WaveformData {
    const sr = 100
    const duration = 60
    const n = sr * duration
    const time = Array.from({ length: n }, (_, i) => i / sr)
    const bhz: number[] = [], bhn: number[] = [], bhe: number[] = []

    for (let i = 0; i < n; i++) {
      const t = time[i]
      let vz = (Math.random() - 0.5) * 0.02
      let ns = (Math.random() - 0.5) * 0.02
      let ew = (Math.random() - 0.5) * 0.02

      if (t > 10 && t < 18) {
        const amp = 0.8 * Math.exp(-(t - 12) * (t - 12) / 8)
        vz += amp * Math.sin(2 * Math.PI * 8 * t)
        ns += amp * 0.3 * Math.sin(2 * Math.PI * 8 * t + 0.5)
        ew += amp * 0.3 * Math.sin(2 * Math.PI * 8 * t + 1.0)
      }

      if (t > 22 && t < 40) {
        const amp = 1.5 * Math.exp(-(t - 28) * (t - 28) / 30)
        vz += amp * 0.4 * Math.sin(2 * Math.PI * 4 * t)
        ns += amp * Math.sin(2 * Math.PI * 4 * t + 0.3)
        ew += amp * Math.sin(2 * Math.PI * 4 * t + 0.8)
      }

      if (t > 35 && t < 55) {
        const amp = 2.0 * Math.exp(-(t - 42) * (t - 42) / 50)
        vz += amp * Math.sin(2 * Math.PI * 1.5 * t)
        ns += amp * Math.sin(2 * Math.PI * 1.5 * t + 0.4)
        ew += amp * Math.sin(2 * Math.PI * 1.5 * t + 0.9)
      }

      bhz.push(vz)
      bhn.push(ns)
      bhe.push(ew)
    }

    return { time, bhz, bhn, bhe, samplingRate: sr }
  }

  function loadMockData() {
    selectedEvent.value = null
    filteredStations.value = [...stations.value]
    selectedStation.value = stations.value[0] || null
    waveform.value = generateMockWaveform()
    picks.value = [
      { id: 'p1', type: 'P', time: 10.2, confidence: 0.92, method: 'STA/LTA' },
      { id: 'p2', type: 'S', time: 22.5, confidence: 0.88, method: 'STA/LTA' },
    ]
    saveState()
  }

  function staLtaPicking(): PhasePick[] {
    if (!waveform.value) return []
    const data = waveform.value.bhz
    const sr = waveform.value.samplingRate
    const staLen = Math.floor(staWindow.value * sr)
    const ltaLen = Math.floor(ltaWindow.value * sr)
    const newPicks: PhasePick[] = []

    let lta = 0
    for (let i = ltaLen; i < data.length - staLen; i++) {
      let sta = 0
      for (let j = 0; j < staLen; j++) sta += data[i + j] * data[i + j]
      sta /= staLen

      lta = 0
      for (let j = 0; j < ltaLen; j++) lta += data[i - j] * data[i - j]
      lta /= ltaLen

      const ratio = lta > 0 ? sta / lta : 0
      if (ratio > threshold.value) {
        const t = waveform.value.time[i]
        const existsNear = newPicks.some(p => Math.abs(p.time - t) < 2)
        if (!existsNear) {
          newPicks.push({
            id: `pick_${Date.now()}_${i}`,
            type: newPicks.length === 0 ? 'P' : 'S',
            time: t,
            confidence: Math.min(1, ratio / 10),
            method: 'STA/LTA'
          })
        }
      }
    }
    return newPicks
  }

  async function uploadAndAnalyze(file: File) {
    isLoading.value = true
    try {
      const formData = new FormData()
      formData.append('file', file)
      const resp = await fetch('/api/waveform/upload', { method: 'POST', body: formData })
      if (resp.ok) {
        const data = await resp.json()
        selectedEvent.value = null
        selectedStation.value = null
        filteredStations.value = [...stations.value]
        waveform.value = data.waveform
        picks.value = data.picks || []
        saveState()
      }
    } catch {
      loadMockData()
    } finally {
      isLoading.value = false
    }
  }

  watch([staWindow, ltaWindow, threshold], () => {
    saveState()
  })

  restoreState()

  return {
    waveform, picks, selectedStation, selectedEvent, filteredStations,
    staWindow, ltaWindow, threshold, isLoading, events, stations,
    selectEvent, selectStation, loadMockData, staLtaPicking, uploadAndAnalyze,
    generateMockWaveform, generateEventStationData, saveState, restoreState
  }
})
