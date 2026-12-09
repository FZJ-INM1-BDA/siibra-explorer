import { Directive, inject, Pipe, PipeTransform } from "@angular/core";
import { FeatureBase } from "../base";
import { SAPI } from "src/atlasComponents/sapi";
import { DestroyDirective } from "src/util/directives/destroy.directive";
import { catchError, map, switchMap } from "rxjs/operators";
import { combineLatest, forkJoin, of } from "rxjs";
import { translateV3Entities } from "src/atlasComponents/sapi/translateV3";
import { Feature } from "src/atlasComponents/sapi/sxplrTypes";
import { defaultdict } from "src/util/fn";

@Directive({
  selector: '[sxplr-nfeature-list-directive]',
  standalone: true,
  exportAs: 'nfeatureAggregator',
  hostDirectives: [
    DestroyDirective
  ]
})

export class NListDirective extends FeatureBase {

  destroy$ = inject(DestroyDirective).destroyed$

  #featureGen(mode: "/feature_n/all" | "/feature_n/curated"){
    return this.TPRBbox$.pipe(
      switchMap(tpbr => {
        const getParcRegPage = (page: number) => this.sapi.v3Get(mode, {
          query: {
            page,
            size: 50,
            parcellation_id: tpbr?.parcellation?.id,
            region_id: tpbr?.region?.name,
          }
        })
        const parcRegFeat = tpbr?.parcellation?.id
        ? getParcRegPage(1).pipe(
          switchMap(resp => this.sapi.iteratePages(resp, getParcRegPage))
        )
        : of([])

        
        const getSpacePage = (page: number) => this.sapi.v3Get(mode, {
          query: {
            page,
            size: 50,
            space_id: tpbr?.template?.id,
          }
        })
        const spaceFeat = tpbr?.template?.id
        ? getSpacePage(1).pipe(
          switchMap(resp => this.sapi.iteratePages(resp, getSpacePage))
        )
        : of([])

        return combineLatest([
          parcRegFeat.pipe(
            catchError(err => {
              console.error(`feature parc error:`, err)
              return of([])
            })
          ),
          spaceFeat.pipe(
            catchError(err => {
              console.error(`feature spec error:`, err)
              return of([])
            })
          )
        ]).pipe(
          map(feat => feat.flatMap(f => f))
        )
      }),
      switchMap(
        features => forkJoin(
          features.map(feature =>
            translateV3Entities.translateFeature(feature)
          )
        )
      )
    )
  }

  constructor(protected sapi: SAPI) {
    super()
  }

  curatedFeatures$ = this.#featureGen("/feature_n/curated")
  allFeatures$ = this.#featureGen("/feature_n/all")
}


export type AggregatedNFeature<T> = {
  label: string
  elements: T[]
}

@Pipe({
  name: 'aggregateNFeature',
  pure: true,
  standalone: true,
})

export class AggregateNFeatureXform<T extends Feature> implements PipeTransform {
  public transform(features: T[]) {
    const aggregator = defaultdict(() => defaultdict(() => [] as T[]))
    for (const feat of features) {
      aggregator[feat.category || 'unknown category'][feat.modality || 'unknown modality'].push(feat)
    }

    const returnValue: AggregatedNFeature<
      AggregatedNFeature<T>
    >[] = []
    
    for (const [label, elements] of Object.entries(aggregator)) {
      const r: AggregatedNFeature<T>[] = []
      for (const [ l , els ] of Object.entries(elements)){
        r.push({
          label: l,
          elements: els
        })
      }
      returnValue.push({
        label,
        elements: r
      })
    }

    return returnValue
  }
}
