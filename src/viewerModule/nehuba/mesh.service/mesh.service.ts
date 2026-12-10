import { Injectable, OnDestroy } from "@angular/core";
import { select, Store } from "@ngrx/store";
import { combineLatest, Observable, of } from "rxjs";
import { distinctUntilChanged, map, switchMap } from "rxjs/operators";
import { IMeshesToLoad } from '../constants'
import { selectorAuxMeshes } from "../store";
import { LayerCtrlEffects } from "../layerCtrl.service/layerCtrl.effects";
import { atlasAppearance, atlasSelection, userInterface } from "src/state";
import { BaseService } from "../base.service/base.service";
import { meshedParcellation } from "../util";

/**
 * control mesh loading etc
 */

@Injectable()
export class NehubaMeshService implements OnDestroy {

  private onDestroyCb: (() => void)[] = []

  constructor(
    private store$: Store<any>,
    private effect: LayerCtrlEffects,
    private baseService: BaseService,
  ){
  }

  ngOnDestroy(): void {
    while(this.onDestroyCb.length > 0) this.onDestroyCb.pop()()
  }


  public auxMeshes$ = this.effect.onATPDebounceNgLayers$.pipe(
    map(({ tmplAuxNgLayers }) => tmplAuxNgLayers),
  )

  #allSegmentMeshes$ = this.baseService.completeNgIdLabelRegionMap$.pipe(
    map(record => {
      const ngIdRecord: Record<string, number[]> = {}

      for (const [ngId, labelToRegion] of Object.entries(record)) {
        for (const [label, ] of Object.entries(labelToRegion)) {
          if (!ngIdRecord[ngId]) {
            ngIdRecord[ngId] = []
          }
          ngIdRecord[ngId].push(Number(label))
        }
      }

      const arr: IMeshesToLoad[] = []

      for (const ngId in ngIdRecord) {
        const labelIndicies = ngIdRecord[ngId]
        arr.push({
          labelIndicies,
          layer: { name: ngId }
        })
      }

      return arr
    })
  )

  #selectedSegmentMeshes$ = combineLatest([
    this.baseService.completeNgIdLabelRegionMap$,
    this.store$.pipe(
      select(atlasSelection.selectors.selectedRegions),
    ),
  ]).pipe(
    switchMap(([record, selectedRegions]) => {
      const ngIdRecord: Record<string, number[]> = {}
      
      const selectedRegionNameSet = new Set(selectedRegions.map(r => r.name))

      for (const [ngId, labelToRegion] of Object.entries(record)) {
        for (const [label, region] of Object.entries(labelToRegion)) {
          if (!ngIdRecord[ngId]) {
            ngIdRecord[ngId] = []
          }
          if (!selectedRegionNameSet.has(region.name)) {
            continue
          }
          ngIdRecord[ngId].push(Number(label))
        }
      }

      const arr: IMeshesToLoad[] = []

      for (const ngId in ngIdRecord) {
        const labelIndicies = ngIdRecord[ngId]
        arr.push({
          labelIndicies,
          layer: { name: ngId }
        })
      }

      return of(arr)
    })
  )

  #auxMesh$ = this.store$.pipe(
    select(selectorAuxMeshes),
    switchMap(auxMeshes => {
      const obj: Record<string, number[]> = {}
      const arr: IMeshesToLoad[] = []
      for (const mesh of auxMeshes) {
        if (!obj[mesh.ngId]) {
          obj[mesh.ngId] = []
        }
        if (mesh.visible) {
          obj[mesh.ngId].push(...mesh.labelIndicies)
        }
      }
      for (const key in obj) {
        arr.push({
          layer: {
            name: key
          },
          labelIndicies: obj[key]
        })
      }
      return of(arr)
    })
  )

  /**
   * when a custom colormap (e.g. connectivity) is applied, the whole parcellation should be
   * colorized. The segment visibility ({@link NehubaLayerControlService.segmentVis$}) already
   * accounts for this, but nehuba's setMeshesToLoad clears visibleSegments as a side effect.
   * So the meshes to load must likewise cover all segments, otherwise the layer holding the
   * selected region collapses back to just that region.
   */
  #customColorMapExists$ = this.store$.pipe(
    select(atlasAppearance.selectors.customLayers),
    map(layers => layers.some(l => l.clType === "customlayer/colormap")),
    distinctUntilChanged(),
  )

  #storeState$ = combineLatest([
    
    this.store$.pipe(
      select(atlasSelection.selectors.selectedTemplate)
    ),
    this.store$.pipe(
      select(atlasSelection.selectors.selectedParcellation)
    ),
    this.store$.pipe(
      select(atlasAppearance.selectors.showAllSegMeshes)
    ),
  ]).pipe(
    map(([ selectedTemplate, selectedParcellation, showAllMeshes ]) => {
      return {
        selectedTemplate, selectedParcellation, showAllMeshes
      }
    })
  )

  public loadMeshes$: Observable<IMeshesToLoad> = combineLatest([
    this.#allSegmentMeshes$,
    this.#selectedSegmentMeshes$,
    this.#auxMesh$,
    this.#storeState$,
    this.#customColorMapExists$,
  ]).pipe(
    switchMap(([ allSegMesh, selectedSegMesh, auxmesh, {selectedTemplate, selectedParcellation, showAllMeshes}, customColorMapExists ]) => {

      const atlasIsMeshed = meshedParcellation({ template: selectedTemplate || undefined, parcellation: selectedParcellation || undefined, })
      if (atlasIsMeshed) {
        return of(...allSegMesh)
      }

      if (showAllMeshes || customColorMapExists) {
        return of(...auxmesh, ...allSegMesh)
      }
      const hasSegSelected = selectedSegMesh.some(v => v.labelIndicies.length !== 0)
      const hasAuxMesh = auxmesh.length > 0
      
      if (hasAuxMesh) {
        return of(...auxmesh, ...selectedSegMesh)
      }

      if (hasSegSelected) {
        return of(...selectedSegMesh)
      }

      return of(...allSegMesh)

    })
  )

  hideSlices$ = this.store$.pipe(
    select(userInterface.selectors.panelMode),
    map(v => v === "V_SPLIT" ? ['slice2', 'slice3']: [])
  )
}
