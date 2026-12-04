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
      <h3 v-if="mode === 'order'" class="is-title">{{ t('statisticsPage.itemPathByOrder') }}</h3>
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
        <section v-for="col in columns" :key="col.slot" class="is-col">
          <h3 class="is-head">{{ t(col.label.key, { n: col.label.n }) }}</h3>
          <ul class="is-list">
            <li v-for="it in col.items" :key="it.itemId" class="is-row">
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
                <div>
                  <dt>{{ t('statisticsPage.itemSlotTime') }}</dt>
                  <dd>{{ formatBuyTime(it.avgTimestampMs) }}</dd>
                </div>
              </dl>
            </li>
          </ul>
        </section>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  formatBuyTime,
  buildItemPath,
  itemSlotLabel,
  starterRows,
  type ItemSlotsResponse,
} from '~/utils/statistics/itemSlotColumns'

const props = defineProps<{
  data: ItemSlotsResponse | null
  pending: boolean
  /** path : départ, core, items 4/5 (aperçu) ; order : grille par ordre d'achat (onglet items). */
  mode: 'path' | 'order'
  itemName: (itemId: number) => string | null
  itemImage: (itemId: number) => string
}>()

const { t, locale } = useI18n()

const columns = computed(() =>
  (props.data?.slots ?? []).map(col => ({ ...col, label: itemSlotLabel(col.slot) }))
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
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 10px;
  align-items: start;
}
@media (max-width: 1100px) {
  .is-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
@media (max-width: 640px) {
  .is-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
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
  color: #f0e6d2;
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
  gap: 8px;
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
