<template>
  <div class="flex h-screen">
    <!-- Sidebar -->
    <div class="w-72 bg-gray-900 p-4 flex flex-col gap-3 border-r border-gray-800 overflow-y-auto">
      <h1 class="text-lg font-bold text-cyan-400">地震波形 P/S 波分析</h1>

      <div>
        <label class="block bg-cyan-500 text-black text-center py-2 rounded cursor-pointer hover:bg-cyan-400 text-sm font-medium">
          上传 SAC/miniSEED
          <input type="file" @change="onUpload" class="hidden" />
        </label>
      </div>
      <button @click="store.loadMockData()" class="bg-gray-800 py-2 rounded text-sm hover:bg-gray-700">
        加载模拟数据
      </button>

      <!-- Events -->
      <div class="bg-gray-800 rounded-xl p-3">
        <div class="flex items-center justify-between mb-2">
          <h3 class="text-cyan-300 font-bold text-sm">地震事件目录</h3>
          <button
            v-if="store.selectedEvent"
            @click="store.selectEvent(null)"
            class="text-xs text-gray-500 hover:text-gray-300"
          >
            取消选择
          </button>
        </div>
        <div
          v-for="e in store.events"
          :key="e.id"
          @click="store.selectEvent(e)"
          class="bg-gray-700 rounded p-2 mb-1 text-xs cursor-pointer hover:bg-gray-600 transition-colors"
          :class="store.selectedEvent?.id === e.id ? 'ring-1 ring-amber-500 bg-amber-900/30' : ''"
        >
          <div class="flex items-center justify-between">
            <span class="font-semibold">M{{ e.magnitude }} {{ e.location }}</span>
          </div>
          <div class="text-gray-500">深度 {{ e.depth }}km | {{ e.originTime.slice(0, 16) }}</div>
          <div class="text-gray-500 mt-1">关联台站: {{ e.stationIds.length }} 个</div>
        </div>
      </div>

      <!-- Stations -->
      <div class="bg-gray-800 rounded-xl p-3">
        <h3 class="text-cyan-300 font-bold text-sm mb-2">
          台站分布
          <span v-if="store.selectedEvent" class="text-gray-500 font-normal">（当前事件关联）</span>
        </h3>
        <div
          v-for="s in store.filteredStations"
          :key="s.id"
          @click="store.selectStation(s)"
          class="bg-gray-700 rounded p-2 mb-1 text-sm cursor-pointer hover:bg-gray-600 transition-colors"
          :class="store.selectedStation?.id === s.id ? 'ring-1 ring-cyan-500' : ''"
        >
          {{ s.name }} <span class="text-gray-400 text-xs">({{ s.latitude.toFixed(1) }}, {{ s.longitude.toFixed(1) }})</span>
        </div>
        <div v-if="!store.filteredStations.length" class="text-gray-600 text-xs">暂无关联台站</div>
      </div>

      <!-- Picks -->
      <div class="bg-gray-800 rounded-xl p-3">
        <h3 class="text-cyan-300 font-bold text-sm mb-2">
          震相拾取结果
          <span v-if="store.selectedStation" class="text-gray-500 font-normal">（{{ store.selectedStation.name }}）</span>
        </h3>
        <div v-for="p in store.picks" :key="p.id" class="flex justify-between bg-gray-700 rounded p-2 mb-1 text-sm">
          <span :class="p.type === 'P' ? 'text-red-400' : 'text-blue-400'">{{ p.type }} 波</span>
          <span>{{ p.time.toFixed(2) }}s</span>
          <span class="text-gray-400">{{ (p.confidence * 100).toFixed(0) }}%</span>
        </div>
        <div v-if="!store.picks.length" class="text-gray-600 text-xs">加载数据后运行拾取</div>
      </div>

      <!-- STA/LTA Parameters -->
      <div class="bg-gray-800 rounded-xl p-3 space-y-2">
        <h3 class="text-cyan-300 font-bold text-sm">STA/LTA 参数</h3>
        <div>
          <label class="text-gray-400 text-xs">STA 窗口: {{ store.staWindow.toFixed(1) }}s</label>
          <input type="range" v-model.number="store.staWindow" min="0.5" max="5" step="0.1" class="w-full" />
        </div>
        <div>
          <label class="text-gray-400 text-xs">LTA 窗口: {{ store.ltaWindow.toFixed(1) }}s</label>
          <input type="range" v-model.number="store.ltaWindow" min="5" max="30" step="0.5" class="w-full" />
        </div>
        <div>
          <label class="text-gray-400 text-xs">触发阈值: {{ store.threshold.toFixed(1) }}</label>
          <input type="range" v-model.number="store.threshold" min="1" max="10" step="0.5" class="w-full" />
        </div>
        <button @click="runPick" class="w-full bg-cyan-600 py-2 rounded text-sm hover:bg-cyan-500">
          运行自动拾取
        </button>
      </div>
    </div>

    <!-- Main: Waveform Charts -->
    <div class="flex-1 flex flex-col gap-2 p-4 overflow-y-auto">
      <div v-if="store.selectedEvent || store.selectedStation" class="bg-gray-800 rounded-xl p-3 flex items-center gap-4">
        <div v-if="store.selectedEvent" class="flex items-center gap-2">
          <span class="text-xs text-gray-500">当前事件:</span>
          <span class="text-sm text-amber-400 font-semibold">M{{ store.selectedEvent.magnitude }} {{ store.selectedEvent.location }}</span>
        </div>
        <div v-if="store.selectedStation" class="flex items-center gap-2">
          <span class="text-xs text-gray-500">当前台站:</span>
          <span class="text-sm text-cyan-400 font-semibold">{{ store.selectedStation.name }}</span>
        </div>
      </div>
      <WaveformChart v-if="store.waveform" />
      <div v-else class="flex-1 flex items-center justify-center text-gray-600">
        请选择事件或上传数据
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useSeismicStore } from './store/seismic'
import WaveformChart from './components/WaveformChart.vue'

const store = useSeismicStore()

function onUpload(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (file) store.uploadAndAnalyze(file)
}

function runPick() {
  store.picks = store.staLtaPicking()
}
</script>
