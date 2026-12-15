import { CommonModule } from "@angular/common";
import { Component, inject } from "@angular/core";
import { select, Store } from "@ngrx/store";
import { BehaviorSubject, combineLatest } from "rxjs";
import { distinctUntilChanged, map, shareReplay, skip, takeUntil } from "rxjs/operators";
import { AtlasDownloadModule } from "src/atlas-download/atlas-download.module";
import { ExperimentalFlagDirective } from "src/experimental/experimental-flag.directive";
import { FeatureModule } from "src/features";
import { PluginModule } from "src/plugin";
import { ScreenshotModule } from "src/screenshot";
import { ShareModule } from "src/share";
import { AngularMaterialModule } from "src/sharedModules";
import { atlasAppearance, atlasSelection, StateModule, userInteraction, userPreference } from "src/state";
import { fromRootStore } from "src/state/atlasSelection";
import { AnnotateCmp } from "src/ui/annotate/annotate.component";
import { DialogModule } from "src/ui/dialogInfo";
import { StopPropagationSADirective } from "src/util/directives/stopPropagation.standalone.directive";
import { SwitchDirective } from "src/util/directives/switch.directive";
import { ToolbarWidgetHost } from "../toolbarWidget/toolbarWidgetHost.directive";
import { KeyFrameModule } from "src/keyframesModule/module";
import { DestroyDirective } from "src/util/directives/destroy.directive";
import { TPBRViewCmp } from "src/features/TPBRView/TPBRView.component";
import { VolumesModule } from "../sapiViews/volumes/volumes.module";
import { UtilModule } from "src/util";
import { SapiViewsCoreSpaceModule } from "../sapiViews/core/space";
import { BANLIST_CONNECTIVITY, EXPERIMENTAL_CONNECTIVITY, SapiViewsFeatureConnectivityModule, WHITELIST_CONNECTIVITY } from "src/features/connectivity";
import { DatasetDialogHandler, DatasetDialogService, ShowDatasetArg } from "src/features/datasetDialog.handler";
import { ConnectivityDialogHandler, ConnectivityDialogService, ShowConnectivityArg } from "src/features/connectivityDialog.handler";
import { ListDirective } from "src/features/list/list.directive";
import { Feature } from "../sapi/sxplrTypes";
import { TFace, TSandsPoint } from "src/util/types";
import { TextSearchFeatureXform } from "src/features/textSearch.pipe";
import { FormsModule } from "@angular/forms";
import { IDS } from "../sapi";
import { NehubaLayerControlService } from "src/viewerModule/nehuba/layerCtrl.service";

@Component({
  selector: 'sxplr-tool-bar',
  templateUrl: './toolbar.template.html',
  styleUrls: [
    './toolbar.style.scss'
  ],
  standalone: true,
  imports: [
    CommonModule,
    AngularMaterialModule,
    DialogModule,
    ShareModule,
    PluginModule,
    StateModule,
    ExperimentalFlagDirective,
    SwitchDirective,
    AnnotateCmp,
    ScreenshotModule,
    AtlasDownloadModule,
    StopPropagationSADirective,
    FeatureModule,
    ToolbarWidgetHost,
    KeyFrameModule,
    TPBRViewCmp,
    VolumesModule,
    UtilModule,
    SapiViewsCoreSpaceModule,
    SapiViewsFeatureConnectivityModule,
    TextSearchFeatureXform,
    FormsModule,
  ],
  hostDirectives: [
    DestroyDirective
  ]
})

export class ToolbarCmp implements DatasetDialogHandler, ConnectivityDialogHandler {

  isSands(input: TSandsPoint | TFace): input is TSandsPoint{
    return input["@type"] === "https://openminds.ebrains.eu/sands/CoordinatePoint" || input["@type"] === "https://openminds.om-i.org/types/CoordinatePoint"
  }

  isListDir(input: unknown): input is ListDirective{
    return input instanceof ListDirective
  }

  ICON_LABELS = {
    SEARCH: "explore more",
    DRAW: "annotate",
    SHARE: "share",
    WIDGETS: "widgets"
  }


  ondestroy$ = inject(DestroyDirective).destroyed$

  #showDsArg$ = new BehaviorSubject<ShowDatasetArg | null>(null)

  #connArg$ = new BehaviorSubject<ShowConnectivityArg | null>(null)

  #clearConnCb: (() => void) | null = null
  openConnectivity(arg: ShowConnectivityArg, cb: (() => void) | null = null): void {
    this.#connArg$.next(arg)
    this.#clearConnCb = cb
  }
  clearConnectivity(){
    this.#connArg$.next(null)
    if (this.#clearConnCb) {
      this.#clearConnCb()
      this.#clearConnCb = null
    }
  }

  #clearDsCb: (() => void) | null = null
  showDatasets(showDsArg: ShowDatasetArg|null, cb: (() => void) | null = null): void {
    this.clearDataset()
    this.#showDsArg$.next(showDsArg)
    this.#clearDsCb = cb
  }
  clearDataset(){
    this.#showDsArg$.next(null)
    if (this.#clearDsCb) {
      this.#clearDsCb()
      this.#clearDsCb = null
    }
  }

  #showConnectivity$ = combineLatest([
    this.store.pipe(
      fromRootStore.distinctATP(),
    ),
    this.store.pipe(
      select(atlasSelection.selectors.selectedRegions)
    ),
    this.store.pipe(
      select(userPreference.selectors.showExperimental)
    )
  ]).pipe(
    map(([atp, regions, exmptFlag]) => {
      if (!atp) {
        return false
      }
      const { atlas, parcellation, template } = atp
      const species = atlas?.species
      
      if (!species) {
        return false
      }
      if (!WHITELIST_CONNECTIVITY.SPECIES.includes(species)) {
        return false
      }

      if (regions.length !== 1) {
        return false
      }
      const region = regions

      if (!template || !parcellation || !region) {
        return false
      }
      if (BANLIST_CONNECTIVITY.SPACE.includes(template.id)) {
        return false
      }

      if (BANLIST_CONNECTIVITY.PARCELLATION.includes(parcellation.id)) {
        return false
      }

      if (
        WHITELIST_CONNECTIVITY.SPACE.includes(template.id)
        || WHITELIST_CONNECTIVITY.PARCELLATION.includes(parcellation.id)
      ) {
        return true
      }

      if (
        exmptFlag
        || EXPERIMENTAL_CONNECTIVITY.SPACE.includes(template.id)
        || EXPERIMENTAL_CONNECTIVITY.PARCELLATION.includes(parcellation.id)
      ) {
        return true
      }

      return false
      
    })
  )

  #atlasSelection$ = combineLatest([
    
    this.store.pipe(
      fromRootStore.distinctATP()
    ),
    this.store.pipe(
      select(atlasSelection.selectors.selectedRegions)
    ),
    this.store.pipe(
      select(atlasSelection.selectors.currentViewport)
    ),
    this.store.pipe(
      select(atlasSelection.selectors.viewerMode)
    ),
    this.store.pipe(
      select(atlasSelection.selectors.selectedPoint)
    )
  ]).pipe(
    map(([ ATP, selectedRegions, currentViewport, viewerMode, selectedPoint ]) => {
      return { ATP, selectedRegions, currentViewport, viewerMode, selectedPoint }
    }),
    shareReplay(1),
  )

  view$ = combineLatest([
    this.#atlasSelection$,
    this.store.pipe(
      select(userInteraction.selectors.selectedFeature)
    ),
    this.store.pipe(
      select(atlasAppearance.selectors.useViewer)
    ),
    this.#showConnectivity$,
    this.#showDsArg$,
    this.#connArg$,
  ]).pipe(
    map(([ { ATP, selectedRegions, currentViewport, viewerMode, selectedPoint }, selectedFeature, useViewer, showConnectivity, showDsArg, connArg ]) => {
      const isBB = ATP?.template?.id === IDS.TEMPLATES.BIG_BRAIN
      return {
        selectedAtlas: ATP?.atlas,
        selectedTemplate: ATP?.template,
        selectedParcellation: ATP?.parcellation,
        selectedPoint,
        selectedRegions: selectedRegions,
        currentViewport,
        selectedFeature,
        viewerMode,
        useViewer,
        showConnectivity,
        showDsArg,
        connArg,
        isBB
      }
    }),
    shareReplay(1),
  )

  hatTip(){
    const layername = "hat"
    NehubaLayerControlService.RegisterLayerName(layername)
    const segments = [11,12, ]

    const opt = {
      "type": "segmentation",
      "opacity": 1,
      "clType": "customlayer/nglayer",
      "segments": segments,
      "transform": [[0.3486808240413666, 0.013240118511021137, -0.48810434341430664, 39500000.0], [-0.46476611495018005, -0.1749013066291809, -0.33675193786621094, -5100000.0], [-0.14971478283405304, 0.5737892985343933, -0.09138496220111847, 67500000.0], [0.0, 0.0, 0.0, 1.0]],
      "source": `precompmesh://https://data-proxy.ebrains.eu/api/v1/buckets/interactive-atlas-viewer/pictures/hat`,
    }

    ;(window as any).nehubaViewer.addLayer(opt, layername)
    
    ;(window as any).nehubaViewer.setSegmentsColors({
      11: [1, 0, 0],
      12: [1, 1, 1],
      // 111: [1, 0, 0],
      // 112: [1, 1, 1],
    }, layername);

    setTimeout(() => {
      (window as any).nehubaViewer.setMeshesToLoad(segments, layername);
    }, 1000)

  }

  constructor(private store: Store, datasetDialogSvc: DatasetDialogService, connectivityDialogSvc: ConnectivityDialogService){
    datasetDialogSvc.register(this)
    connectivityDialogSvc.register(this)
    this.ondestroy$.subscribe(() => {
      datasetDialogSvc.deregister(this)
      connectivityDialogSvc.deregister(this)
    })

    /**
     * on ATPR update, dismiss the shown dataset / connectivity views, since
     * they were populated for the previous atlas/template/parcellation/region.
     */
    this.#atlasSelection$.pipe(
      map(({ ATP, selectedRegions }) =>
        `${ATP?.atlas?.id}\n${ATP?.template?.id}\n${ATP?.parcellation?.id}\n${selectedRegions.map(r => r.name).join(',')}`
      ),
      distinctUntilChanged(),
      skip(1),
      takeUntil(this.ondestroy$),
    ).subscribe(() => {
      this.clearDataset()
      this.clearConnectivity()
    })
  }

  selectFeature(feature: Feature){

    this.store.dispatch(
      userInteraction.actions.showFeature({
        feature
      })
    )
  }

  clearSelectedFeature(){
    this.store.dispatch(
      userInteraction.actions.clearShownFeature()
    )
  }

  clearSpecialViewMode(){
    this.store.dispatch(
      atlasSelection.actions.clearViewerMode()
    )
  }

  clearSelectedPoint(){
    this.store.dispatch(
      atlasSelection.actions.clearSelectedPoint()
    )
  }
}