import { DOCUMENT } from "@angular/common";
import { Inject, Injectable } from "@angular/core";
import { select, Store } from "@ngrx/store";
import { concat, from, timer } from "rxjs";
import { distinctUntilChanged, map, switchMap, tap } from "rxjs/operators";
import { IDS } from "src/atlasComponents/sapi";
import { atlasAppearance, atlasSelection } from "src/state";
import { fromRootStore } from "src/state/atlasSelection";
import { getShaderFromMeta } from "src/util/fn";

const SSP_LAYER_NAME = "ssp-layer"
const SSP_SRC = "https://tiamat-webservice.apps.prod-jsccloud.ebrains.eu/precomputed/ssp/santa_xxl.png"
/**
 * Ad hoc "monkey patch" service for seasonal / whimsical effects.
 *
 * This whole directory (src/seasonal/) is intended to be throwaway.
 * To tear it down: delete src/seasonal/ and remove SeasonalModule from
 * the imports array in src/main.module.ts.
 */
@Injectable()
export class SeasonalService {
  constructor(
    @Inject(DOCUMENT) private document: Document,
    @Inject(Store) private store: Store
  ){
    console.log("foo?")
  }

  /**
   * Returns true during the active season. Keep this narrow so the effect
   * self-disables even if the directory outlives the season.
   */
  get isSeason(): boolean {
    const now = new Date()
    // December 15th onwards
    return now.getMonth() === 11 && now.getDate() >= 15
  }

  /**
   * Entry point. Called once at APP_INITIALIZER.
   * Put the whimsy here.
   */
  init(): void {
    console.log(this.isSeason)
    if (!this.isSeason) {
      return
    }


    
    from(
      fetch(`${SSP_SRC}/meta.json`).then(res => res.json())
    ).pipe(
      switchMap(meta => 
        this.store.pipe(
          fromRootStore.distinctATP(),
          map(atp => {
            
            return {
              template: atp?.template,
              meta
            }
          }),
        )
      )
    ).subscribe(v => {
      const { template: space, meta } = v
      
      if (space?.id === IDS.TEMPLATES.BIG_BRAIN) {
        this.store.dispatch(
          atlasAppearance.actions.addCustomLayers({
            customLayers: [
              {
                legacySpecFlag: "old",
                clType: "customlayer/nglayer",
                id: SSP_LAYER_NAME,
                source: "precomputed://https://tiamat-webservice.apps.prod-jsccloud.ebrains.eu/precomputed/ssp/santa_xxl.png",
                meta,
                transform: meta['transform'],
                shader: getShaderFromMeta(meta),
              }
            ]
          })
        )
      } else {
        this.store.dispatch(
          atlasAppearance.actions.removeCustomLayers({
            customLayers: [
              {
                id: SSP_LAYER_NAME
              }
            ]
          })
        )
      }
    })
  }
}
