import { Directive, inject, Pipe, PipeTransform } from "@angular/core";
import { FeatureBase } from "../base";
import { SAPI } from "src/atlasComponents/sapi";
import { DestroyDirective } from "src/util/directives/destroy.directive";
import { catchError, map, scan, startWith, switchMap, tap } from "rxjs/operators";
import { BehaviorSubject, combineLatest, forkJoin, of } from "rxjs";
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

  #nsBusy$ = new BehaviorSubject<Record<string, boolean>>({})
  busy$ = this.#nsBusy$.pipe(
    scan((acc, curr) => ({ ...acc, ...curr })),
    map(record => Object.values(record).some(flag => !!flag))
  )

  destroy$ = inject(DestroyDirective).destroyed$

  #featureGen(mode: "/feature_n/all"){
    return this.TPRBbox$.pipe(
      switchMap(tpbr => {
        const parckey = `${mode}::parc`
        const spacekey = `${mode}::space`
        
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
          switchMap(resp => this.sapi.iteratePages(resp, getParcRegPage)),
          startWith([])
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
          switchMap(resp => this.sapi.iteratePages(resp, getSpacePage)),
          startWith([])
        )
        : of([])

        const setState = (key: string) => (state: boolean) => {
          this.#nsBusy$.next({
            [key]: state
          })
        }

        const setParc = setState(parckey)
        const setSpace = setState(spacekey)

        return combineLatest([
          parcRegFeat.pipe(
            tap(() => setParc(true), () => setParc(false), () => setParc(false)),
            catchError(err => {
              console.error(`feature parc error:`, err)
              return of([])
            })
          ),
          spaceFeat.pipe(
            tap(() => setSpace(true), () => setSpace(false), () => setSpace(false)),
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

  curatedFeatures$ = this.TPRBbox$.pipe(
    switchMap(tpbr => {
      const busykey = `curated`
      
      const getFeatPage = (page: number) => this.sapi.v3Get("/feature_n/curated", {
        query: {
          page,
          size: 50,
          parcellation_id: tpbr?.parcellation?.id,
          region_id: tpbr?.region?.name,
          space_id: tpbr?.template?.id
        }
      })
      const feat$ = tpbr?.parcellation?.id
      ? getFeatPage(1).pipe(
        switchMap(resp => this.sapi.iteratePages(resp, getFeatPage)),
        startWith([])
      )
      : of([])


      const setState = (state: boolean) => {
        this.#nsBusy$.next({
          [busykey]: state
        })
      }


      return feat$.pipe(
        tap(() => setState(true), () => setState(false), () => setState(false))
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
