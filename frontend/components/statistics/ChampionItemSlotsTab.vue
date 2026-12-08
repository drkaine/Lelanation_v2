<template>
  <div class="item-slots-tab">
    <div v-if="pending" class="text-sm text-text/70">
      {{ t('statisticsPage.loading') }}
    </div>
    <div v-else-if="!columns.length" class="statistics-empty-panel p-4">
      {{ t('statisticsPage.itemSlotsEmpty') }}
    </div>
    <div v-else class="is-wrap">
      <div
        v-if="mode === 'path' && (path.starter || path.core || path.later.length)"
        class="is-path"
      >
        <section v-if="path.starter" class="is-block">
          <h3 class="is-head">{{ t('statisticsPage.itemPathStarting') }}</h3>
          <div class="is-set">
            <template v-for="id in path.starter.items" :key="id">
              <img
                v-if="itemImage(id)"
                :src="itemImage(id)"
                :alt="itemName(id) ?? String(id)"
                :title="itemName(id) ?? String(id)"
                class="is-icon"
                width="36"
                height="36"
                loading="lazy"
              />
              <span v-else class="is-icon is-icon-empty">{{ id }}</span>
            </template>
          </div>
          <p class="is-meta">
            <span :class="wrClass(path.starter.winrate)"
              >{{ path.starter.winrate.toFixed(2) }}%</span
            >
            ·
            {{
              t('statisticsPage.itemPathGames', { n: path.starter.games.toLocaleString(locale) })
            }}
          </p>
        </section>
        <section v-if="path.core" class="is-block">
          <h3 class="is-head">{{ t('statisticsPage.itemPathCore') }}</h3>
          <div class="is-set">
            <template v-for="(id, i) in path.core.items" :key="id">
              <span v-if="i > 0" class="is-arrow" aria-hidden="true">→</span>
              <img
                v-if="itemImage(id)"
                :src="itemImage(id)"
                :alt="itemName(id) ?? String(id)"
                :title="itemName(id) ?? String(id)"
                class="is-icon"
                width="36"
                height="36"
                loading="lazy"
              />
              <span v-else class="is-icon is-icon-empty">{{ id }}</span>
            </template>
          </div>
          <p class="is-meta">
            <span :class="wrClass(path.core.winrate)">{{ path.core.winrate.toFixed(2) }}%</span>
            · {{ t('statisticsPage.itemPathGames', { n: path.core.games.toLocaleString(locale) }) }}
          </p>
        </section>
        <section v-for="col in path.later" :key="`later-${col.slot}`" class="is-block">
          <h3 class="is-head">{{ t('statisticsPage.itemSlotN', { n: col.slot }) }}</h3>
          <div class="is-set">
            <template v-for="(it, i) in col.items" :key="it.itemId">
              <span v-if="i > 0" class="is-or">{{ t('statisticsPage.itemPathOr') }}</span>
              <div class="is-alt">
                <img
                  v-if="itemImage(it.itemId)"
                  :src="itemImage(it.itemId)"
                  :alt="itemName(it.itemId) ?? String(it.itemId)"
                  :title="itemName(it.itemId) ?? String(it.itemId)"
                  class="is-icon"
                  width="36"
                  height="36"
                  loading="lazy"
                />
                <span v-else class="is-icon is-icon-empty">{{ it.itemId }}</span>
                <span :class="['is-alt-wr', wrClass(it.winrate)]"
                  >{{ it.winrate.toFixed(2) }}%</span
                >
                <span class="is-alt-games">{{ it.games.toLocaleString(locale) }}</span>
              </div>
            </template>
          </div>
        </section>
      </div>
      <div v-if="mode === 'order'" class="is-title-row">
        <h3 class="is-title">{{ t('statisticsPage.itemPathByOrder') }}</h3>
        <button
          type="button"
          class="is-info"
          :aria-expanded="legendOpen"
          aria-controls="item-path-lane-legend"
          :title="t('statisticsPage.itemPathLaneProfile')"
          @click="legendOpen = !legendOpen"
        >
          i
        </button>
      </div>
      <dl v-if="mode === 'order' && legendOpen" id="item-path-lane-legend" class="is-legend">
        <div v-for="key in LANE_PROFILE_KEYS" :key="key">
          <dt>
            {{ t(`statisticsPage.championMatchupDominanceShort.${key}`) }} —
            {{ t(`statisticsPage.championMatchupDominance.${key}`) }}
          </dt>
          <dd>{{ t(`statisticsPage.championMatchupDominanceDetail.${key}`) }}</dd>
        </div>
      </dl>
      <div v-if="mode === 'order'" class="is-grid">
        <section v-if="starters.length" class="is-col">
          <h3 class="is-head">{{ t('statisticsPage.itemPathStarting') }}</h3>
          <ul class="is-list">
            <li v-for="set in starters" :key="set.items.join('-')" class="is-row">
              <div class="is-set">
                <template v-for="id in set.items" :key="id">
                  <img
                    v-if="itemImage(id)"
                    :src="itemImage(id)"
                    :alt="itemName(id) ?? String(id)"
                    :title="itemName(id) ?? String(id)"
                    class="is-icon"
                    width="36"
                    height="36"
                    loading="lazy"
                  />
                  <span v-else class="is-icon is-icon-empty">{{ id }}</span>
                </template>
              </div>
              <dl class="is-stats">
                <div>
                  <dt>{{ t('statisticsPage.itemSlotWr') }}</dt>
                  <dd :class="wrClass(set.winrate)">{{ set.winrate.toFixed(1) }}</dd>
                </div>
                <div>
                  <dt>{{ t('statisticsPage.itemSlotPr') }}</dt>
                  <dd>{{ set.pickrate.toFixed(1) }}</dd>
                </div>
                <div>
                  <dt>{{ t('statisticsPage.itemSlotGames') }}</dt>
                  <dd>{{ set.games.toLocaleString(locale) }}</dd>
                </div>
              </dl>
            </li>
          </ul>
        </section>
        <section v-for="col in lockColumns" :key="col.slot" class="is-col">
          <h3 class="is-head">{{ t(itemSlotLabel(col.slot).key, { n: col.slot }) }}</h3>
          <ul class="is-list" :class="{ 'is-list-pending': pathPending }">
            <li v-for="it in col.items" :key="it.itemId">
              <component
                :is="fetchPath && col.lockable ? 'button' : 'div'"
                :type="fetchPath && col.lockable ? 'button' : undefined"
                class="is-row"
                :class="{ 'is-lockable': fetchPath && col.lockable, 'is-locked': it.locked }"
                :aria-pressed="fetchPath && col.lockable ? it.locked : undefined"
                :title="fetchPath && col.lockable ? t('statisticsPage.itemLockHint') : undefined"
                @click="fetchPath && col.lockable ? onLock(col.index, it.itemId) : undefined"
              >
                <img
                  v-if="itemImage(it.itemId)"
                  :src="itemImage(it.itemId)"
                  :alt="itemName(it.itemId) ?? String(it.itemId)"
                  class="is-icon"
                  width="36"
                  height="36"
                  loading="lazy"
                />
                <span v-else class="is-icon is-icon-empty">{{ it.itemId }}</span>
                <dl class="is-stats">
                  <div>
                    <dt>{{ t('statisticsPage.itemSlotWr') }}</dt>
                    <dd :class="wrClass(it.winrate)">{{ it.winrate.toFixed(1) }}</dd>
                  </div>
                  <div>
                    <dt>{{ t('statisticsPage.itemSlotPr') }}</dt>
                    <dd>{{ it.pickrate.toFixed(1) }}</dd>
                  </div>
                  <div>
                    <dt>{{ t('statisticsPage.itemSlotGames') }}</dt>
                    <dd>{{ it.games.toLocaleString(locale) }}</dd>
                  </div>
                  <div>
                    <dt>{{ t('statisticsPage.itemSlotTime') }}</dt>
                    <dd>{{ formatBuyTime(it.avgTimestampMs) }}</dd>
                  </div>
                </dl>
                <span v-if="laneBadges(it.lane, 3).length" class="is-badges">
                  <span
                    v-for="b in laneBadges(it.lane, 3)"
                    :key="b.key"
                    :class="['is-badge', `is-badge-${b.tone}`]"
                    :title="`${t(`statisticsPage.championMatchupDominanceShort.${b.key}`)} : ${t(`statisticsPage.championMatchupSignalLevel.${b.level}`)}`"
                    >{{ t(`statisticsPage.championMatchupDominanceShort.${b.key}`) }}
                    {{ t(`statisticsPage.championMatchupSignalLevelShort.${b.level}`) }}</span
                  >
                </span>
              </component>
            </li>
            <li v-if="!col.items.length" class="is-row-empty">—</li>
          </ul>
        </section>
      </div>
      <div v-if="mode === 'order'" class="is-cards">
        <section v-for="card in acrossCards" :key="card.key" class="is-col">
          <h3 class="is-head">{{ t(`statisticsPage.itemCardSection.${card.key}`) }}</h3>
          <ul class="is-list" :class="{ 'is-list-pending': pathPending }">
            <li v-for="it in card.items" :key="it.itemId">
              <div class="is-row">
                <img
                  v-if="itemImage(it.itemId)"
                  :src="itemImage(it.itemId)"
                  :alt="itemName(it.itemId) ?? String(it.itemId)"
                  :title="itemName(it.itemId) ?? String(it.itemId)"
                  class="is-icon"
                  width="36"
                  height="36"
                  loading="lazy"
                />
                <span v-else class="is-icon is-icon-empty">{{ it.itemId }}</span>
                <dl class="is-stats">
                  <div>
                    <dt>{{ t('statisticsPage.itemSlotWr') }}</dt>
                    <dd :class="wrClass(it.winrate)">{{ it.winrate.toFixed(1) }}</dd>
                  </div>
                  <div>
                    <dt>{{ t('statisticsPage.itemSlotPr') }}</dt>
                    <dd>{{ it.pickrate.toFixed(1) }}</dd>
                  </div>
                  <div>
                    <dt>{{ t('statisticsPage.itemSlotGames') }}</dt>
                    <dd>{{ it.games.toLocaleString(locale) }}</dd>
                  </div>
                </dl>
              </div>
            </li>
            <li v-if="!card.items.length" class="is-row-empty">—</li>
          </ul>
        </section>
        <section v-if="opponents.length" class="is-col">
          <h3 class="is-head">{{ t('statisticsPage.itemPathMatchups') }}</h3>
          <ul class="is-list" :class="{ 'is-list-pending': pathPending }">
            <li v-for="o in opponents" :key="o.opponentChampionId">
              <button
                type="button"
                class="is-row is-lockable"
                :class="{ 'is-locked': o.opponentChampionId === opponent }"
                :aria-pressed="o.opponentChampionId === opponent"
                :title="t('statisticsPage.itemPathOpponentHint')"
                @click="onOpponent(o.opponentChampionId)"
              >
                <img
                  v-if="championImage?.(o.opponentChampionId)"
                  :src="championImage?.(o.opponentChampionId) ?? ''"
                  :alt="championName?.(o.opponentChampionId) ?? String(o.opponentChampionId)"
                  :title="championName?.(o.opponentChampionId) ?? String(o.opponentChampionId)"
                  class="is-icon"
                  width="36"
                  height="36"
                  loading="lazy"
                />
                <span v-else class="is-icon is-icon-empty">{{
                  championName?.(o.opponentChampionId) ?? o.opponentChampionId
                }}</span>
                <dl class="is-stats">
                  <div>
                    <dt>{{ t('statisticsPage.itemSlotWr') }}</dt>
                    <dd :class="wrClass(o.winrate)">{{ o.winrate.toFixed(1) }}</dd>
                  </div>
                  <div>
                    <dt>{{ t('statisticsPage.itemSlotPr') }}</dt>
                    <dd>{{ o.pickrate.toFixed(1) }}</dd>
                  </div>
                  <div>
                    <dt>{{ t('statisticsPage.itemSlotGames') }}</dt>
                    <dd>{{ o.games.toLocaleString(locale) }}</dd>
                  </div>
                </dl>
                <span class="is-badges">
                  <span
                    v-for="b in laneBadges(o.lane, 4)"
                    :key="b.key"
                    :class="['is-badge', `is-badge-${b.tone}`]"
                    >{{ t(`statisticsPage.championMatchupDominanceShort.${b.key}`) }}
                    {{ t(`statisticsPage.championMatchupSignalLevelShort.${b.level}`) }}</span
                  >
                  <span v-if="!laneBadges(o.lane, 4).length" class="is-badge">{{
                    t('statisticsPage.championMatchupSignalLevelShort.even')
                  }}</span>
                </span>
              </button>
            </li>
          </ul>
        </section>
      </div>
      <div v-if="mode === 'order' && fetchPath" class="is-lockbar">
        <span>{{
          hasItemLock(locked) || opponent
            ? t('statisticsPage.itemLockActive', {
                games: (pathData?.lockedGames ?? 0).toLocaleString(locale),
              })
            : t('statisticsPage.itemLockHint')
        }}</span>
        <button
          v-if="hasItemLock(locked) || opponent"
          type="button"
          class="is-reset"
          @click="resetLock"
        >
          {{ t('statisticsPage.itemLockReset') }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  formatBuyTime,
  buildItemPath,
  itemSlotLabel,
  starterRows,
  type ItemSlotsResponse,
} from '~/utils/statistics/itemSlotColumns'
import {
  hasItemLock,
  itemPathQuery,
  itemsAcrossSlots,
  laneBadges,
  LANE_PROFILE_KEYS,
  mergeLockedColumns,
  popularAndWinning,
  toggleItemLock,
  type ItemLock,
  type ItemPathResponse,
} from '~/utils/statistics/itemPathLock'

const props = defineProps<{
  data: ItemSlotsResponse | null
  pending: boolean
  /** path : départ, core, items 4/5 (aperçu) ; order : grille par ordre d'achat (onglet items). */
  mode: 'path' | 'order'
  itemName: (itemId: number) => string | null
  itemImage: (itemId: number) => string
  /** Onglet items : chemin verrouillé (query path/opponent) ; absent = pas de verrou. */
  fetchPath?: (query: string) => Promise<ItemPathResponse | null>
  championName?: (championId: number) => string | null
  championImage?: (championId: number) => string | null
}>()

const { t, locale } = useI18n()

const columns = computed(() => props.data?.slots ?? [])
const legendOpen = ref(false)

const locked = ref<ItemLock>([])
const opponent = ref<number | null>(null)
const pathData = ref<ItemPathResponse | null>(null)
const pathPending = ref(false)
let pathRequest = 0

const lockColumns = computed(() => mergeLockedColumns(columns.value, pathData.value, locked.value))
/** Cartes en plus : items tous slots confondus, hors bottes et starters (suivent le verrou / l'adversaire). */
const acrossCards = computed(() => {
  const excludeIds = new Set(starters.value.flatMap(set => set.items))
  const filtered =
    (hasItemLock(locked.value) || opponent.value !== null) && (pathData.value?.lockedGames ?? 0) > 0
  const total = filtered ? (pathData.value?.lockedGames ?? 0) : (props.data?.totalGames ?? 0)
  const { popular, winning } = popularAndWinning(
    itemsAcrossSlots(lockColumns.value, total, { excludeIds }),
    {
      limit: 8,
      minShare: 0.02,
    }
  )
  return [
    { key: 'popular', items: popular },
    { key: 'winning', items: winning },
  ]
})
const opponents = computed(() => pathData.value?.opponents ?? [])

async function loadPath() {
  if (props.mode !== 'order' || !props.fetchPath || !props.data) return
  const req = ++pathRequest
  pathPending.value = true
  const res = await props.fetchPath(itemPathQuery(locked.value, opponent.value))
  if (req !== pathRequest) return
  pathData.value = res
  pathPending.value = false
}

function onLock(index: number, itemId: number) {
  locked.value = toggleItemLock(locked.value, index, itemId)
  loadPath().catch(() => undefined)
}

function onOpponent(id: number) {
  opponent.value = opponent.value === id ? null : id
  loadPath().catch(() => undefined)
}

function resetLock() {
  locked.value = []
  opponent.value = null
  loadPath().catch(() => undefined)
}

watch(
  () => props.data,
  () => {
    locked.value = []
    opponent.value = null
    pathData.value = null
    loadPath().catch(() => undefined)
  },
  { immediate: true }
)

const starters = computed(() => (props.data ? starterRows(props.data) : []))

const path = computed(() =>
  props.data ? buildItemPath(props.data) : { starter: null, core: null, later: [] }
)

function wrClass(wr: number): string {
  if (wr >= 52) return 'is-good'
  if (wr < 48) return 'is-bad'
  return ''
}
</script>

<style scoped>
.is-path {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 14px;
}
.is-block {
  padding: 10px 12px;
  border: 1px solid #463714;
  border-radius: 10px;
  background: var(--color-chrome);
  min-width: 0;
}
.is-set {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 6px;
}
.is-arrow,
.is-or {
  color: #a09b8c;
  font-size: 12px;
}
.is-or {
  text-transform: uppercase;
  font-weight: 700;
}
.is-alt {
  display: flex;
  flex-direction: column;
  align-items: center;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.is-alt-wr {
  color: #f0e6d2;
}
.is-alt-games {
  color: #a09b8c;
}
.is-meta {
  margin: 6px 0 0;
  font-size: 12px;
  text-align: center;
  color: #a09b8c;
  font-variant-numeric: tabular-nums;
}
.is-title {
  margin: 0 0 8px;
  font-size: 15px;
  font-weight: 700;
  color: #f0e6d2;
}
.is-grid {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.is-grid .is-list {
  flex-direction: row;
  flex-wrap: wrap;
}
.is-grid .is-list > li {
  flex: 0 1 220px;
  min-width: 0;
}
.is-cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 10px;
  align-items: start;
  margin-top: 10px;
}
.is-col {
  padding: 10px;
  border: 1px solid #463714;
  border-radius: 10px;
  background: var(--color-chrome);
  min-width: 0;
}
.is-head {
  margin: 0 0 8px;
  font-size: 14px;
  font-weight: 700;
  color: var(--color-gold-300);
  text-align: center;
}
.is-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.is-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.is-lockable {
  width: 100%;
  padding: 4px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.is-lockable:hover,
.is-lockable:focus-visible {
  border-color: #785a28;
}
.is-locked {
  border-color: #c8aa6e;
  background: rgb(200 170 110 / 12%);
}
.is-list-pending {
  opacity: 0.6;
}
.is-row-empty {
  color: #a09b8c;
  text-align: center;
}
.is-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}
.is-title-row .is-title {
  margin: 0;
}
.is-info {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border: 1px solid rgb(200 170 110 / 60%);
  border-radius: 9999px;
  background: none;
  color: #c8aa6e;
  font-size: 11px;
  font-style: italic;
  font-weight: 700;
  cursor: pointer;
}
.is-info[aria-expanded='true'] {
  background: rgb(200 170 110 / 15%);
}
.is-legend {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));
  gap: 6px 16px;
  margin: 6px 0 10px;
  padding: 8px 10px;
  border-radius: 8px;
  background: rgb(0 0 0 / 25%);
  font-size: 11px;
}
.is-legend dt {
  font-weight: 600;
  color: #f0e6d2;
}
.is-legend dd {
  margin: 0;
  color: #a09b8c;
}
.is-badges {
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
  width: 100%;
}
.is-badge {
  padding: 1px 5px;
  border-radius: 4px;
  font-size: 10px;
  color: #a09b8c;
  background: rgb(160 155 140 / 12%);
}
.is-badge-good {
  color: #4ade80;
  background: rgb(74 222 128 / 12%);
}
.is-badge-bad {
  color: #f87171;
  background: rgb(248 113 113 / 12%);
}
.is-lockbar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
  font-size: 12px;
  color: #a09b8c;
}
.is-reset {
  padding: 3px 10px;
  border: 1px solid #785a28;
  border-radius: 6px;
  background: none;
  color: #f0e6d2;
  font: inherit;
  cursor: pointer;
}
.is-icon {
  flex: none;
  width: 36px;
  height: 36px;
  border-radius: 4px;
  border: 1px solid #463714;
}
.is-icon-empty {
  display: grid;
  place-items: center;
  font-size: 9px;
  color: #a09b8c;
}
.is-stats {
  margin: 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 6px;
  font-size: 11px;
  min-width: 0;
  flex: 1;
}
.is-stats div {
  display: flex;
  justify-content: space-between;
  gap: 4px;
}
.is-stats dt {
  color: #a09b8c;
}
.is-stats dd {
  margin: 0;
  color: #f0e6d2;
  font-variant-numeric: tabular-nums;
}
.is-good {
  color: #4ade80 !important;
}
.is-bad {
  color: #f87171 !important;
}
</style>
