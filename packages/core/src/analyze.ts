/**
 * The single analysis entry point.
 *
 * `apps/web` calls this and renders the result. The app contains no analysis
 * logic of its own — that was V1's fatal structural flaw, where a vendored copy
 * of the analyser let two consumers agree only by coincidence.
 */

import { analyzeDefense, type DefenseSummary } from './defense/index.js'
import { analyzeDps, type DpsSummary, type SkillDamage } from './dps/index.js'
import { indexBreakdowns, type BreakdownIndex } from './model/breakdowns.js'
import { attributeToItems, type AttributionReport } from './model/attribution.js'
import { normalizePassives, type PassiveAllocation } from './model/passives.js'
import { inactiveSetReport, normalizeItems, type EquippedItem, type InactiveSetReport } from './model/slots.js'
import { keystoneEffectsOf, NO_KEYSTONE_EFFECTS, type KeystoneEffects } from './keystones/index.js'
import { gearRecommendations, measureRecommendations, mergeGearRecommendations, recommend, type AllocatedCounts } from './recommend/index.js'
import type { RecommendationReport } from './recommend/types.js'
import { reconcile, type ReconciliationReport } from './reconcile/index.js'
import type { ModTiers } from './gear/tiers.js'
import type { BaseCatalog } from './gear/bases.js'
import { auditGemLevels, type GemLevelAudit, type GemLevelRequirements } from './gear/gem-levels.js'
import { checkItemRequirements, requirementRecommendation, type RequirementShortfall } from './gear/requirements.js'
import { compareRecommendations } from './recommend/index.js'
import { activeSkillSet, type PobSnapshot } from './pob/snapshot.js'
import { resolveItemMods } from './gear/text-mods.js'
import { analyzeItem } from './gear/analyze.js'
import { gearFitReport, type GearFitReport } from './gear/fit.js'
import type { SupportCatalog } from './gems/catalog.js'
import type { MainSkillContext } from './recommend/gear.js'
import { effectiveCritMultiplier } from './recommend/offence.js'
import { CRIT_UNINVESTED, DAMAGE_TYPE_MIN_SHARE } from './thresholds.js'
import { readPlayerStats, readPobSnapshotFromCode } from './pob/export.js'
import { readPobConfig, type PobConfig } from './pob/config.js'
import { pobCodeGaps, type PobGap } from './pob/analyze.js'
import { applyPobEngine, type EngineNote, type PobEngineResult } from './pob/engine.js'
import { codeBreakdowns, type CodeBreakdowns } from './pob/code-breakdowns.js'
import { snapshotItems } from './pob/items.js'
import { readPobMainSkill } from './pob/main-skill.js'
import { inactiveSetFromPob, readPobSkillGroups, type PobSkillGroup } from './pob/skill-groups.js'
import { mainSkillNote } from './dps/main-skill.js'
import { assessBuild, type BuildAssessment } from './score/index.js'
import { checkTreeVersion, resolveAllocation, TREE_UNCHECKED, type PassiveTree, type TreeCheck } from './tree/index.js'
import { ailmentImmunities, type AilmentStatus } from './defense/ailments.js'
import type { LadderSummary } from './ninja/ladder.js'
import type { CharModel, CharModelResponse, NinjaItem } from './model/types.js'
import { ANALYSIS_ENGINE_VERSION, importHash } from './cache/key.js'
import type { DataVersion } from './provenance/index.js'

export interface CharacterIdentity {
  name: string
  account: string
  league: string
  level: number | null
  /** Ascendancy, e.g. "Deadeye". */
  className: string | null
  updatedUtc: string | null
}

/** Where the character came from: poe.ninja's computed model, or a pasted Path of Building code (NP1-6). */
export type AnalysisSource = 'poe.ninja' | 'pob-export'

export interface Analysis {
  identity: CharacterIdentity
  /** Which source the figures were read from. A code has no name, account or league; its breakdowns are read from its lines (CP-1). */
  source: AnalysisSource
  /** What this source cannot answer, stated rather than filled in. Empty for poe.ninja. */
  sourceGaps: PobGap[]
  /** What Path of Building's engine added to a pasted code (`AnalyzeOptions.engine`); null when it was not run. */
  engine: EngineNote | null
  /**
   * The unwrapped character model.
   *
   * Carried so consumers reading parts of the payload this summary does not
   * cover — jewels, sockets, gem quality — need not re-unwrap the envelope and
   * risk disagreeing with the analysis about which model they are looking at.
   */
  model: CharModel
  defense: DefenseSummary
  dps: DpsSummary
  passives: PassiveAllocation
  items: EquippedItem[]
  /** What sits in the inactive weapon set; informational, nothing here counts towards the build. */
  inactiveSet: InactiveSetReport
  /** Ailment immunities from equipped gear and, when the tree data was given, allocated nodes. */
  ailments: AilmentStatus[]
  /** Every skill group in the attached Path of Building export, both skill sets. Null without an export. */
  pobSkillGroups: PobSkillGroup[] | null
  breakdowns: BreakdownIndex
  /**
   * What each equipped item is holding up, and what the sheet would read
   * without it. Empty of items when the tree of contributions did not add up —
   * see model/attribution.ts, which reports why.
   */
  attribution: AttributionReport
  /**
   * Corrections implied by allocated keystones, applied only where the
   * character's own stats corroborate them. Neutral when no tree was supplied:
   * keystone names come from the tree data, so without it none can be resolved.
   */
  keystones: KeystoneEffects
  /**
   * Whether the tree data covers every allocated node (HG1-9). Keystones are
   * trusted from the tree only when this is `current`.
   */
  treeCheck: TreeCheck
  recommendations: RecommendationReport
  /**
   * Per-item Gear fit, archetype and derived stat weights. A labelled readout only (GF1-2): it never feeds
   * `recommendations` order or `assessment`. Null without the affix data (`options.tiers`), because no
   * ceiling can be known without it.
   */
  gearFit: GearFitReport | null
  /** The overall verdict, and the reasons behind it. */
  assessment: BuildAssessment
  /** Present when a PoB export was attached and decoded. */
  reconciliation: ReconciliationReport | null
  /** PoB's own computed stats, when available — an independent second opinion. */
  pobStats: Record<string, number> | null
  /**
   * The configuration the attached PoB export was saved with. This is what
   * turns "110k DPS" into "110k DPS against a non-boss enemy that is chilled,
   * ignited and bleeding".
   */
  pobConfig: PobConfig | null
  /** PoB's `<MinionStat>` table from the attached export; empty when the build has no minion, null with no export. */
  pobMinionStats: Record<string, number> | null
  /** Items whose base asks for more than the code gives (PB-15 row 8). Empty without `options.bases` or a code. */
  itemRequirements: RequirementShortfall[]
  /** Corrupted gem levels, and gems above the character's level (PB-15 row 9). Empty for a poe.ninja character. */
  gemLevels: GemLevelAudit
  /** Which data and which import produced this result (GF1 item 9). */
  stamp: AnalysisStamp
  /** Non-fatal problems worth telling the user about. */
  warnings: string[]
}

export interface AnalysisStamp {
  /** Game data revision passed in `options.dataVersion`; null when none was, never guessed. */
  dataRevision: string | null
  /** When that data was exported; null when unknown. */
  extractedAt: string | null
  /** `importHash` of the analysed model: the same import always gives the same hash. */
  importHash: string
  engineVersion: number
}

/** Accept either the raw `{type, charModel}` envelope or a bare charModel. */
export function unwrapCharModel(input: CharModelResponse | CharModel | unknown): CharModel {
  if (!input || typeof input !== 'object') {
    throw new Error('Expected a poe.ninja character model object.')
  }
  const maybe = input as CharModelResponse
  let model = input as CharModel
  // A present `charModel` key is the envelope's model. Anything but an object there
  // (a list, a string) is a drifted payload, not a bare model to analyse.
  if (maybe.charModel !== undefined && maybe.charModel !== null) {
    if (typeof maybe.charModel !== 'object' || Array.isArray(maybe.charModel)) {
      throw new Error('The poe.ninja envelope has a charModel that is not an object; the payload may have changed.')
    }
    model = maybe.charModel
  }
  assertCharModelShape(model)
  return model
}

// Fields the analyzer iterates or reads by key. A field that is present with the
// wrong kind is a drifted payload: fail loudly rather than analyse odd values.
// Absent and null fields are fine; the analyzer already treats them as unknown.
const CHAR_MODEL_LISTS = ['skills', 'items', 'jewels', 'flasks', 'keystones'] as const
const CHAR_MODEL_OBJECTS = ['defensiveStats', 'breakdowns'] as const
const CHAR_MODEL_NUMBERS = ['level', 'baseClass'] as const

function assertCharModelShape(model: CharModel): void {
  const bag = model as unknown as Record<string, unknown>
  for (const key of CHAR_MODEL_LISTS) {
    if (bag[key] != null && !Array.isArray(bag[key])) {
      throw new Error(`Character model field "${key}" is not a list; the poe.ninja payload may have changed.`)
    }
  }
  for (const key of CHAR_MODEL_OBJECTS) {
    const value = bag[key]
    if (value != null && (typeof value !== 'object' || Array.isArray(value))) {
      throw new Error(`Character model field "${key}" is not an object; the poe.ninja payload may have changed.`)
    }
  }
  for (const key of CHAR_MODEL_NUMBERS) {
    if (bag[key] != null && typeof bag[key] !== 'number') {
      throw new Error(`Character model field "${key}" is not a number; the poe.ninja payload may have changed.`)
    }
  }
}

/**
 * Options for the full analysis.
 *
 * Every one is optional, and every one only ever makes the analysis MORE
 * specific. Omitted, the findings stand as they were: vaguer, never wrong.
 *
 * `tiers` is optional because the affix artifact is 2 MB and neither adapter
 * wants it loaded unconditionally. Supplied, the recommendations become
 * concrete — "recraft this suffix on that item into this affix" instead of
 * "source resistance from gear".
 *
 * `tree` is what resolves allocated node ids to keystone NAMES. Without it no
 * keystone correction can be applied, so a Chaos Inoculation build reads as an
 * ordinary one — which is why both adapters pass it.
 *
 * `ladder` is a sample of observed damage figures. Without it the offence half
 * of the assessment is left unscored rather than graded against thresholds
 * nobody measured.
 */
export interface AnalyzeOptions {
  /** PoB skill data. With it the gear pass flags lines that cannot affect the main skill. */
  catalog?: SupportCatalog
  tiers?: ModTiers
  /** Item bases (`bases.json`): with it a code's items are checked against the attributes and level they need. */
  bases?: BaseCatalog
  /** Per gem, the character level each gem level needs (`skill-levels.json`): with it a code's gems are checked for "N levels behind". */
  gemLevelRequirements?: GemLevelRequirements
  tree?: PassiveTree
  ladder?: LadderSummary | null
  /**
   * `pob-export` when the model came from `pobToCharModel`. Its attached export is then the
   * source itself, so it is read for config and skill groups, and with `tree` for per-stat breakdowns read from its
   * lines (`pob/code-breakdowns.ts`). It is reconciled only against those lines, never against itself.
   */
  source?: AnalysisSource
  /** The shipped game data version (`readDataVersion` of `version.json`), echoed in `Analysis.stamp`. */
  dataVersion?: DataVersion | null
  /**
   * PoB's own engine on the same code (`services/pob-engine`, `fetchPobEngine`): a pasted code, or the code a
   * poe.ninja hand-off carries. It adds the damage of every group with no figure yet, labelled `pob-calc`
   * (`pob/engine.ts`); figures already there are kept.
   */
  engine?: PobEngineResult | null
}

/**
 * Findings, made concrete when the affix data is available and corrected when
 * an allocated keystone invalidates one.
 *
 * The gear pass never widens the set on its own — it replaces the engine's
 * generic entry for a resistance with a specific one about a specific item, and
 * adds tier upgrades the engine could not see. If the affix data resolves
 * nothing for this character, the original findings are returned unchanged.
 */
/** Allocated node counts for the unspent-points question: main tree and ascendancy wheel (class node excluded), from a resolved tree. */
function allocatedCounts(resolved: ReturnType<typeof resolveAllocation> | null): AllocatedCounts | undefined {
  if (!resolved) return undefined
  return { mainTree: resolved.mainTree.length, ascendancy: resolved.ascendancy.filter((n) => !n.isAscendancyClassNode).length }
}

/** Requirement shortfalls join the list as gear findings (PB-15 row 8); the summary count is recomputed. */
function withRequirements(report: RecommendationReport, shortfalls: readonly RequirementShortfall[]): RecommendationReport {
  if (!shortfalls.length) return report
  const recommendations = [...report.recommendations, ...shortfalls.map((s) => requirementRecommendation(s, 'pob-export'))].sort(
    compareRecommendations,
  )
  const actionable = recommendations.filter((r) => r.category !== 'question').length
  return {
    ...report,
    recommendations,
    buildIsSound: false,
    summary: `${actionable} actionable ${actionable === 1 ? 'improvement' : 'improvements'} found, ranked by score gain per unit of cost.`,
  }
}

function recommendationsFor(
  model: CharModel,
  options: AnalyzeOptions,
  keystones: KeystoneEffects,
  preferredSkill: string | null,
  skill: MainSkillContext | null,
  allocated?: AllocatedCounts,
): RecommendationReport {
  const report = recommend(model, keystones, { preferredSkill }, allocated)
  if (!options.tiers) return report

  const gear = gearRecommendations({
    items: normalizeItems(model),
    defense: analyzeDefense(model),
    tiers: options.tiers,
    skill,
    keystones,
  })
  if (!gear.length) return report

  const recommendations = mergeGearRecommendations(
    report.recommendations,
    measureRecommendations(gear, analyzeDefense(model), keystones),
  )
  const actionable = recommendations.filter((r) => r.category !== 'question').length
  return {
    ...report,
    recommendations,
    buildIsSound: recommendations.length === 0,
    // Recounted after the merge: superseded findings are gone from the list.
    summary: actionable
      ? `${actionable} actionable ${actionable === 1 ? 'improvement' : 'improvements'} found, ranked by score gain per unit of cost.`
      : report.summary,
  }
}

/**
 * Whether poe.ninja's damage figure and Path of Building's are the same number.
 *
 * Undefined when there is nothing to compare. This decides whether the PoB
 * export's saved configuration may be used to qualify poe.ninja's DPS: the
 * configuration describes what PoB computed, and attaching it to a figure PoB
 * disagrees with would caveat the wrong number.
 */
export function pobDpsAgreement(report: ReconciliationReport | null): boolean | undefined {
  const check = report?.checks.find((c) => c.stat.startsWith('dps:'))
  if (!check || check.severity === 'unresolved') return undefined
  return check.severity === 'match'
}

/** The main skill's PoB types and damage split, for rules that need to know what the skill can use. */
function skillContext(dps: DpsSummary, catalog: SupportCatalog | undefined): MainSkillContext | null {
  const primary = dps.primary
  const types = primary && catalog ? catalog.activeTypes(primary.name) : null
  if (!primary || !types) return null
  return {
    name: primary.name,
    types,
    dealt: new Set(primary.damageSplit.filter((s) => s.percent >= DAMAGE_TYPE_MIN_SHARE).map((s) => s.type)),
    crit: (effectiveCritMultiplier(primary) ?? 1) >= CRIT_UNINVESTED,
  }
}

/** The same damage reading, labelled as Path of Building's: a converted code's figures are PoB's, not poe.ninja's. */
function asPobDps(dps: DpsSummary): DpsSummary {
  // Figures PoB's engine added (`pob-calc`) keep their own label.
  const relabel = <T extends { provenance: unknown }>(s: T): T => (s.provenance === 'pob-calc' ? s : { ...s, provenance: 'pob-export' })
  const skills = dps.skills.map(relabel)
  const same = (s: SkillDamage | null) => (s ? (skills.find((k) => k.name === s.name) ?? relabel(s)) : null)
  return {
    ...dps,
    skills,
    primary: same(dps.primary),
    hitSkills: dps.hitSkills.map((s) => same(s)!),
    supportSkills: dps.supportSkills.map((s) => same(s)!),
    provenance: 'pob-export',
    unresolved: skills.length
      ? null
      : 'The Path of Building code names no main skill with a damage figure. Select the main skill in Path of Building and export again.',
  }
}

function withResolvedMods(model: CharModel, tiers: ModTiers): CharModel {
  const out: CharModel = { ...model }
  if (Array.isArray(model.items)) out.items = resolveItemMods(model.items, tiers)
  if (Array.isArray(model.jewels)) out.jewels = resolveItemMods(model.jewels as NinjaItem[], tiers)
  return out
}

export async function analyzeCharacter(
  input: CharModelResponse | CharModel | unknown,
  options: AnalyzeOptions = {},
): Promise<Analysis> {
  return analyzeModel(input, options)
}

/**
 * The analysis behind `analyzeCharacter` and `analyzeSnapshot`. `preRead`: the model's code already read, so the
 * code is not decoded a second time (`analyzeSnapshot`); omitted, it is decoded from `pathOfBuildingExport`.
 */
export async function analyzeModel(
  input: CharModelResponse | CharModel | unknown,
  options: AnalyzeOptions = {},
  preRead?: PobSnapshot,
): Promise<Analysis> {
  const source: AnalysisSource = options.source ?? 'poe.ninja'
  const fromCode = source === 'pob-export'
  const unwrapped = unwrapCharModel(input)
  // A code's items are text; the affix data proves which mods they are (`gear/text-mods.ts`).
  let model: CharModel = fromCode && options.tiers ? withResolvedMods(unwrapped, options.tiers) : unwrapped
  const warnings: string[] = []

  let pobStats: Record<string, number> | null = null
  let pobConfig: PobConfig | null = null
  let exportMain: string | null = null
  let pobSkillGroups: PobSkillGroup[] | null = null
  let pobMinionStats: Record<string, number> | null = null
  let unmappedSlots: string[] = []
  let fromCodeLines: CodeBreakdowns | null = null
  let engineNote: EngineNote | null = null
  let fullDpsRows = 0
  let gemLevels: GemLevelAudit = { rows: [], notChecked: [] }
  let codeLevel: number | null = null
  if (preRead || model.pathOfBuildingExport) {
    try {
      const snapshot = preRead ?? (await readPobSnapshotFromCode(model.pathOfBuildingExport!))
      // CP-1: a code's per-stat breakdowns, read from its own lines and checked against its PlayerStats.
      if (fromCode && options.tree) fromCodeLines = codeBreakdowns(snapshot, model, options.tree)
      pobStats = readPlayerStats(snapshot)
      exportMain = readPobMainSkill(snapshot)?.name ?? null
      pobConfig = readPobConfig(snapshot)
      pobSkillGroups = readPobSkillGroups(snapshot)
      pobMinionStats = snapshot.minionStats
      codeLevel = snapshot.build.level
      gemLevels = auditGemLevels(activeSkillSet(snapshot)?.groups ?? [], codeLevel, options.gemLevelRequirements)
      fullDpsRows = snapshot.fullDpsSkills.filter((r) => (r.value ?? 0) > 0).length
      unmappedSlots = snapshotItems(snapshot).unmapped
      if (options.engine) {
        const applied = applyPobEngine(model, snapshot, pobStats, options.engine)
        model = applied.model
        engineNote = applied.note
      }
    } catch (err) {
      warnings.push(
        `The attached Path of Building export could not be decoded (${(err as Error).message}), so poe.ninja's numbers could not be cross-checked.`,
      )
    }
  }

  // A copy: the caller's model is never written to.
  if (fromCodeLines) model = { ...model, breakdowns: fromCodeLines.breakdowns }
  const unreproduced = fromCodeLines ? fromCodeLines.checks.filter((c) => !c.agrees) : null

  const defense = analyzeDefense(model)
  const ninjaDps = analyzeDps(model, { preferredSkill: exportMain })
  const baseDps = fromCode ? asPobDps(ninjaDps) : ninjaDps
  const mainSkill = mainSkillNote(baseDps, exportMain)
  const dps: DpsSummary = mainSkill ? { ...baseDps, mainSkill } : baseDps
  const passives = normalizePassives(model)
  const items = normalizeItems(model)
  const indexed = indexBreakdowns(model)
  const have = (k: string): number | undefined => pobStats?.[k]
  const itemRequirements = fromCode
    ? checkItemRequirements({
        items,
        bases: options.bases ?? null,
        attributes:
          have('Str') !== undefined && have('Dex') !== undefined && have('Int') !== undefined
            ? { str: have('Str')!, dex: have('Dex')!, int: have('Int')! }
            : null,
        level: codeLevel,
      })
    : []
  const breakdowns: BreakdownIndex = unreproduced
    ? { ...indexed, unreproduced: new Map(unreproduced.map((c) => [c.stat, c.reason ?? ''])) }
    : indexed

  // Keystone names live in the tree data, so without it nothing can be
  // resolved. Report the neutral result rather than a guess: an uncorrected
  // reading is merely less specific, while a guessed keystone would be wrong.
  const resolvedTree = options.tree ? resolveAllocation(options.tree, passives) : null
  const treeCheck = options.tree && resolvedTree ? checkTreeVersion(options.tree, resolvedTree) : { ...TREE_UNCHECKED, missing: [] }
  // HG1-2: an unconfirmed keystone is applied from the tree only once the tree
  // is known to match the character's; a contradicted one never is.
  const keystones = resolvedTree
    ? keystoneEffectsOf(resolvedTree.keystones, defense, {
        // A code's weapon-set nodes are split off its main tree (`snapshotToCharModel`), so `passives.live`
        // is the live tree for a code as for poe.ninja.
        treeCurrent: treeCheck.status === 'current',
      })
    : NO_KEYSTONE_EFFECTS
  if (treeCheck.status === 'stale') {
    const missing = treeCheck.missing
    warnings.push(
      `${missing.length} allocated passive node${missing.length === 1 ? '' : 's'} (id ${missing.join(', ')}) ${missing.length === 1 ? 'is' : 'are'} not in this tree data (${treeCheck.treeName}). ` +
        'Their effects are not read, so keystone and notable findings may be incomplete. The data may predate the character’s tree version.',
    )
  }

  // A code is compared with its own lines (its breakdown, when read), never with itself.
  const reconciliation = !pobStats
    ? null
    : !fromCode
      ? reconcile(model, pobStats, { pobMainSkill: exportMain })
      : fromCodeLines
        ? reconcile(model, pobStats, { codeChecks: fromCodeLines.checks })
        : null
  const dpsAgrees = pobDpsAgreement(reconciliation)

  const analysis: Analysis = {
    source,
    engine: engineNote,
    sourceGaps: fromCode
      ? pobCodeGaps(pobStats ?? {}, {
          items: model.items?.length ?? 0,
          unmapped: unmappedSlots,
          textOnly: [...(model.items ?? []), ...((model.jewels as NinjaItem[] | undefined) ?? [])].reduce(
            (n, it) => n + (it.itemData.textOnlyMods?.length ?? 0),
            0,
          ),
        }, unreproduced?.map((c) => c.label), { engine: engineNote !== null && !engineNote.loadError, fullDpsRows })
      : [],
    identity: {
      name: model.name ?? '',
      account: model.account ?? '',
      league: model.league ?? '',
      level: typeof model.level === 'number' ? model.level : null,
      className: model.class ?? null,
      updatedUtc: model.updatedUtc ?? null,
    },
    defense,
    dps,
    passives,
    items,
    inactiveSet: pobSkillGroups ? inactiveSetFromPob(inactiveSetReport(model), pobSkillGroups) : inactiveSetReport(model),
    pobSkillGroups,
    ailments: ailmentImmunities(items, resolvedTree ? resolvedTree.live : null),
    breakdowns,
    attribution: attributeToItems(breakdowns, items, defense),
    keystones,
    treeCheck,
    model,
    recommendations: withRequirements(
      recommendationsFor(model, options, keystones, exportMain, skillContext(dps, options.catalog), allocatedCounts(resolvedTree)),
      itemRequirements,
    ),
    gearFit: options.tiers
      ? gearFitReport({
          items: items.map((i) => analyzeItem(i, options.tiers!, defense)),
          tiers: options.tiers,
          defensive: model.defensiveStats,
          // Unknown (no catalog) stays null: the offence half is then reported missing, not guessed.
          skillTypes: options.catalog && dps.primary ? options.catalog.activeTypes(dps.primary.name) : null,
        })
      : null,
    assessment: assessBuild({
      defense,
      dps,
      keystones,
      pobConfig,
      // Omitted rather than defaulted when there is nothing to compare: false
      // would assert the two engines disagree, which is a different claim.
      ...(dpsAgrees === undefined ? {} : { pobDpsAgrees: dpsAgrees }),
      ladder: options.ladder ?? null,
    }),
    reconciliation,
    pobStats,
    pobConfig,
    pobMinionStats,
    itemRequirements,
    gemLevels,
    stamp: {
      dataRevision: options.dataVersion?.dataRevision ?? null,
      extractedAt: options.dataVersion?.extractedAt ?? null,
      importHash: await importHash(model as unknown as Record<string, unknown>),
      engineVersion: ANALYSIS_ENGINE_VERSION,
    },
    warnings,
  }

  // Only identified stats count. A stat id with no known name is `unmapped` in
  // the report and never raises a banner; a total that disagrees with poe.ninja's
  // own breakdown parts is a different claim from a disagreement with PoB.
  if (analysis.reconciliation) {
    const majors = analysis.reconciliation.checks.filter((c) => c.severity === 'major')
    const vsPob = majors.filter((c) => c.otherSource === 'pob-export').length
    const vsOwn = majors.length - vsPob
    if (vsPob > 0) {
      warnings.push(
        `${vsPob} stat${vsPob === 1 ? ' disagrees' : 's disagree'} between poe.ninja and the attached Path of Building export. See the reconciliation report before trusting those figures.`,
      )
    }
    if (vsOwn > 0) {
      warnings.push(
        fromCode
          ? `${vsOwn} stat total${vsOwn === 1 ? '' : 's'} in the code ${vsOwn === 1 ? 'isn’t' : 'aren’t'} reproduced by its own item, passive, quest and base lines, so no item is credited with a share. See the reconciliation report.`
          : `${vsOwn} stat total${vsOwn === 1 ? '' : 's'} do${vsOwn === 1 ? 'es' : ''} not match poe.ninja’s own breakdown arithmetic. See the reconciliation report.`,
      )
    }
  }

  // An allocated keystone that the character's own stats contradict is worth
  // saying out loud: it usually means the profile has not been reindexed since
  // the tree changed, and every conclusion that keystone would have corrected
  // was left uncorrected on purpose.
  for (const unverified of keystones.unverified) {
    warnings.push(
      `${unverified.keystone} is allocated on the passive tree, but ${unverified.reason}. Its corrections were not applied${
        unverified.kind === 'contradicted' && !fromCode
          ? ' — poe.ninja may not have reindexed this character since the tree changed'
          : ''
      }.`,
    )
  }

  return analysis
}
