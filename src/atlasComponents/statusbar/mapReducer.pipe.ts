import { Pipe, PipeTransform } from "@angular/core";
import { SxplrMap, SxplrParcellation, SxplrTemplate } from "../sapi/sxplrTypes";
import { defaultdict } from "src/util/fn";
import { IDS } from "../sapi";

export type ReducedMapGroup = {
  id: string
  type: 'reducedMapGrp'
  name: string
  label: string
  maps: SxplrMap[]
  classifiers: Record<string, string>
}

@Pipe({
  name: 'atlasMapRed',
  pure: true,
  standalone: true
})
export class AtlasMapReducerXform implements PipeTransform {
  public transform(maps: SxplrMap[], parcellations: SxplrParcellation[]): ReducedMapGroup[] {
    const returnArr: ReducedMapGroup[] = []
    const dfdict = defaultdict(() => [] as SxplrMap[])
    const classifiers: Record<string, Record<string, string>> = {}
    const parcIdByKey: Record<string, string> = {}
    for (const m of maps) {
      const classifier: Record<string, string> = {}
      const parc = parcellations.find(p => p.id === m.parcellationId)

      const mapType = m.type.toLowerCase()
      classifier['mapType'] = mapType

      let key = `${mapType} map`
      // mapped parcellations (e.g. high resolution) may share mapType + versionName with the
      // regular parcellation; keep them in their own group so they are not merged away
      const mapped = PARC_ID_MAPPING[m.parcellationId]
      if (mapped) {
        key += ` - ${mapped}`
      }
      if (parc?.versionName) {
        key += ` - ${parc.versionName}`
        classifier['version'] = parc.versionName
      } else {
        key += ` - other`
        classifier['version'] = "unknown"
      }
      dfdict[key].push(m)
      classifiers[key] = classifier
      parcIdByKey[key] = m.parcellationId
    }

    for (const [maptype, maps] of Object.entries(dfdict)) {
      // use the PARC_ID_MAPPING override when the parcellation is mapped, otherwise fall back to the mapType
      const label = PARC_ID_MAPPING[parcIdByKey[maptype]] || classifiers[maptype]?.['mapType'] || maptype
      returnArr.push({
        id: maptype,
        type: 'reducedMapGrp',
        name: maptype,
        label,
        maps,
        classifiers: classifiers[maptype] || {}
      })
    }
    return returnArr
  }
}

const pipe = new AtlasMapReducerXform()

@Pipe({
  name: 'currAtlasMapRed',
  pure: true,
  standalone: true
})
export class CurrentAtlasMapReduceXform implements PipeTransform {
  public transform(currmap: SxplrMap, maps: SxplrMap[], parcellations: SxplrParcellation[]): ReducedMapGroup | undefined {
    const v = pipe.transform(maps, parcellations)
    return v.find(grp => grp.maps.find(m => m.id === currmap?.id))
  }
}

@Pipe({
  name: 'filterMapGrp',
  pure: true,
  standalone: true
})

export class FilterMapGrpPipe implements PipeTransform {
  transform(input: ReducedMapGroup[], classifiers: Record<string, string>[]) {

    if (classifiers.length === 0) {
      return input
    }
    return input.filter(grp => {
      for (const obj of classifiers) {
        for (const key in obj) {
          if (grp.classifiers[key] !== obj[key]) {
            return false
          }
        }
      }
      return true
    })
  }
}

/**
 * Grid / pivot view of maps: rows = parcellation versions (newest first),
 * columns = map type (Labelled / Statistical / ...).
 * Assumes exactly the two classifiers `version` and `mapType`.
 */
export type MapGridCell = {
  maps: SxplrMap[]
  selected: boolean
}

export type MapGridRow = {
  label: string
  parcellation: SxplrParcellation | null
  isNewest: boolean
  isCurrent: boolean
  cells: MapGridCell[]
}

export type MapGrid = {
  columns: { type: SxplrMap["type"], label: string }[]
  rows: MapGridRow[]
}

const COLUMN_ORDER: SxplrMap["type"][] = ["LABELLED", "STATISTICAL", "UNKNOWN"]
const COLUMN_LABEL: Record<SxplrMap["type"], string> = {
  LABELLED: "Labelled",
  STATISTICAL: "Statistical",
  UNKNOWN: "Other",
}
const PARC_ID_MAPPING = {
  [IDS.PARCELLATION.JBABB]: "individual space",
  [IDS.PARCELLATION.WAXHOLM_ISOCORTEX]: "iso- and proisocortical",
  [IDS.PARCELLATION.ISOCORTEX]: "Isocortex",
  [IDS.PARCELLATION.CORTICAL_LAYERS]: "Cortical layers",
  // fibre bundle parcellations share mapType + (no) version, so they merge away without a
  // per-parcellation key. Override with their short names to keep each reachable.
  [IDS.PARCELLATION.FIBER_DEEP]: "Deep fibre bundles",
  [IDS.PARCELLATION.FIBER_SUPERFICIAL]: "Superficial fibre bundles",
  [IDS.PARCELLATION.FIBER_SUPERFICIAL_HCP]: "Superficial fiber Bundles HCP",
  // DiFuMo / functional modes resolutions likewise merge without a per-parcellation key.
  [IDS.PARCELLATION.D64]: "Functional modes 64",
  [IDS.PARCELLATION.D128]: "Functional modes 128",
  [IDS.PARCELLATION.D256]: "Functional modes 256",
  [IDS.PARCELLATION.D512]: "Functional modes 512",
  [IDS.PARCELLATION.D1024]: "Functional modes 1024",
}

@Pipe({
  name: 'mapGridReducer',
  pure: true,
  standalone: true
})
export class MapGridReducerPipe implements PipeTransform {
  transform(maps: SxplrMap[], allParcVersions: SxplrParcellation[], selectedMap?: SxplrMap, parcellations?: SxplrParcellation[]): MapGrid {
    // which columns are actually present, in canonical order
    const presentTypes = new Set(maps.map(m => m.type))
    const columns = COLUMN_ORDER
      .filter(t => presentTypes.has(t))
      .map(type => ({ type, label: COLUMN_LABEL[type] }))

    const byParc = defaultdict(() => [] as SxplrMap[])
    for (const m of maps) {
      byParc[m.parcellationId].push(m)
    }

    const buildCells = (parcMaps: SxplrMap[]): MapGridCell[] =>
      columns.map(col => {
        // maps of different spaces are also here
        const fittingMaps = parcMaps.filter(m => m.type === col.type)
        return { maps: fittingMaps, selected: fittingMaps.some(m => m.id === selectedMap?.id) }
      })

    const rows: MapGridRow[] = []
    const seen = new Set<string>()

    // newest is the last element of allParcVersions -> display descending
    const newestId = allParcVersions[allParcVersions.length - 1]?.id
    for (const parc of [...allParcVersions].reverse()) {
      seen.add(parc.id)
      rows.push({
        label: parc.versionName || parc.shortName || parc.name,
        parcellation: parc,
        isNewest: parc.id === newestId,
        isCurrent: parc.id === selectedMap?.parcellationId,
        cells: buildCells(byParc[parc.id] || []),
      })
    }

    // non-versioned parc: one row per distinct parcellation
    if (allParcVersions.length === 0) {
      for (const [parcId, parcMaps] of Object.entries(byParc)) {
        seen.add(parcId)
        const foundParc = (parcellations || []).find(p => p.id === parcId)
        rows.push({
          label: PARC_ID_MAPPING[parcId] || (foundParc && (foundParc.shortName || foundParc.name)) || parcMaps[0]?.name || parcId,
          parcellation: null,
          isNewest: false,
          isCurrent: parcId === selectedMap?.parcellationId,
          cells: buildCells(parcMaps),
        })
      }
    }

    // anything left over (maps outside the known versions) -> "other"
    const leftover = maps.filter(m => !seen.has(m.parcellationId))
    if (leftover.length) {
      let label = "other"
      for (const m of leftover) {
        const mappedlabel = PARC_ID_MAPPING[m.parcellationId]
        label = mappedlabel
        break
      }
      rows.push({
        label,
        parcellation: null,
        isNewest: false,
        isCurrent: leftover.some(m => m.parcellationId === selectedMap?.parcellationId),
        cells: buildCells(leftover),
      })
    }

    return { columns, rows }
  }
}

@Pipe({
  name: 'gatherMapGrpClassifiers',
  pure: true,
  standalone: true
})

export class GatherMapGrpClassifersPipe implements PipeTransform {
  transform(input: ReducedMapGroup[]): Record<string, string[]> {
    const dfClassifiers = defaultdict(() => new Set<string>())
    for (const obj of input) {
      for (const key in obj.classifiers) {
        dfClassifiers[key].add(obj.classifiers[key])
      }
    }

    const returnV: Record<string, string[]> = {}
    for (const [key, values] of Object.entries(dfClassifiers)) {
      returnV[key] = Array.from(values)
    }
    return returnV
  }
}

/**
 * A selectable space, annotated with whether the current parcellation is
 * actually mapped in it. When `mapped` is false, the space is only reachable
 * via the current aggregation (i.e. a different parcellation of the same
 * aggregation is mapped there) and selecting it will prompt for a compatible
 * parcellation.
 */
export type SpaceOption = SxplrTemplate & { mapped: boolean }

@Pipe({
  name: 'mapToSpaces',
  pure: true,
  standalone: true,
})

export class MapToSpacesPipe implements PipeTransform {
  transform(selectedMap: SxplrMap, availableMaps: SxplrMap[], availableSpaces: SxplrTemplate[]): SpaceOption[] {
    if (!selectedMap) {
      return []
    }
    // `availableMaps` is already scoped to the current aggregation by the caller.
    const sameTypeMaps = availableMaps.filter(m => m.type === selectedMap.type)

    // spaces in which the current parcellation is mapped (the original behaviour)
    const mappedSpaceIds = new Set(
      sameTypeMaps
        .filter(m => m.parcellationId === selectedMap.parcellationId)
        .map(m => m.spaceId)
    )

    // when an aggregation is available, broaden the candidate spaces to every
    // space covered by the aggregation; otherwise fall back to the parcellation
    // scoped spaces.
    const hasAggregation = !!selectedMap.aggregation?.id
    const candidateSpaceIds = hasAggregation
      ? new Set(sameTypeMaps.map(m => m.spaceId))
      : mappedSpaceIds

    return availableSpaces
      .filter(sp => candidateSpaceIds.has(sp.id))
      .map(sp => ({ ...sp, mapped: mappedSpaceIds.has(sp.id) }))
  }
}

interface HasName {
  name: string
}

const BANNED_FEATURENAMES = [
  "ebrains",
  "layerwisebigbrainintensities",
  "BigBrainIntensityProfile",
]

@Pipe({
  name: 'featureCategoryBanFilter',
  pure: true,
  standalone: true,
})

export class FeatureCategoryBanFilePipe<T extends HasName> implements PipeTransform {
  transform(value: T[]): T[] {

    return value.filter(m => 
      !BANNED_FEATURENAMES.some(bannedFeatureName => 
        m.name.toLowerCase().includes(bannedFeatureName.toLocaleLowerCase())
      )
    )

    // return value.filter(m => !BAN_NAME.includes(m.name) )
  }
}

@Pipe({
  name: 'aggregateTotalByNames',
  pure: true,
  standalone: true
})

export class AggregteTotalByNamesPipe implements PipeTransform{
  public transform(totalByName: Record<string, number>, names: string[]) {
    if (!totalByName) {
      return 0
    }
    let count = 0
    for (const [ name, total ] of Object.entries(totalByName)){
      if (names.includes(name)) {
        count += total
      }
    }
    return count
  }
}