import { Directive, Inject, Input } from "@angular/core";
import { BehaviorSubject, combineLatest, concat, forkJoin, from, Observable, of } from "rxjs";
import { catchError, debounceTime, distinctUntilChanged, finalize, map, scan, shareReplay, startWith, switchMap, tap, withLatestFrom } from "rxjs/operators";
import { SAPI } from "src/atlasComponents/sapi";
import { Feature, SimpleCompoundFeature, SxplrRegion, SxplrTemplate, VoiFeature } from "src/atlasComponents/sapi/sxplrTypes";
import { MetaV1Schema, PathReturn } from "src/atlasComponents/sapi/typeV3";
import { isVoiData, notQuiteRight } from "../guards";
import { DARKTHEME } from "src/util/injectionTokens";
import { ExperimentalService } from "src/experimental/experimental.service";

const BUSY_NS = {
  RES: 'BUSY::RES',
  PLOTLY: 'BUSY::PLOTLY',
  DETAIL: 'BUSY::DETAIL',
} as const

type ExtraParams = Partial<{
  regions: SxplrRegion[]
  space: SxplrTemplate
}>

const GEOM_DIR_KEY = "https://schema.brainatlas.eu/apps.ebrains.eu/geom-svc/directory"

type PlotlyResponse = PathReturn<"/feature/{feature_id}/plotly">

/**
 * experimental
 * remove once cpn is properly introduced
 * (with transform.json and meta.json etc)
 */
const BIGBRAIN_XZ = [
  [-70.677, 62.222],
  [-70.677, -58.788],
  [68.533, -58.788],
  [68.533, 62.222],
]

async function findViewAsCpn(voi: Feature): Promise<VolumesViewAs[]> {
  if (!isVoiData(voi)) {
    return []
  }
  const found = /B20_([0-9]{4})/.exec(voi?.ngVolume?.url || '')
  if (!found) {
    return []
  }
  const baseUrl = "https://gateway.brainatlas.eu"
  const sectionId = parseInt(found[1])
  const sectionIdStr = sectionId.toString().padStart(4, '0')
  const realYDis = (sectionId * 2e4 - 70010000) / 1e6
  const url = `${baseUrl}/gpuvm-deploy/cuda/bb1micron/B20_${sectionIdStr}.tif::pipelines/cpn.json`
  const resp = await fetch(`${url}/meta.json`)
  const meta: MetaV1Schema = await resp.json()
  if (!meta.transform) {
    return []
  }
  meta.transform[1][3] -= 40e3
  return [
    {
      label: "Contour proposal network",
      type: "volumes",
      volumes: [
        voi.ngVolume,
        {
          info: null,
          transform: meta.transform,
          // replace with /cpn later
          url: `${baseUrl}/gpuvm-deploy/cuda/bb1micron/B20_${sectionIdStr}.tif::pipelines/cpn.json`,
          meta: {
            preferredColormap: ["rgba (4 channel)"],
            version: 1,
            bestViewPoints: [{
              type: "enclosed",
              points: BIGBRAIN_XZ.map(([x, z]) => ({
                type: "point",
                value: [x, realYDis, z]
              }))
            }]
          },
          format: "neuroglancer-precomputed",
          insertIndex: 2
        }
      ],
      contributors: [
        `Eric Upschulte`,
        `Alexander Oberstraß`
      ],
      title: 'Contour proposal network',
      desc: "This visualization shows the overlay of CPN classification on top of the 1um histological scan.",
      links: [
        {
          href: `https://huggingface.co/spaces/ericup/celldetection`,
          text: `huggingface.co/spaces/ericup/celldetection`
        },
        {
          href: `https://github.com/FZJ-INM1-BDA/celldetection`,
          text: `github.com/FZJ-INM1-BDA/celldetection`
        },
        {
          href: `https://doi.org/10.1016/j.media.2022.102371`,
          text: `10.1016/j.media.2022.102371`
        },
        {
          href: `https://proceedings.mlr.press/v212/upschulte23a.html`,
          text: `Uncertainty-Aware Contour Proposal Networks for Cell Segmentation in Multi-Modality High-Resolution Microscopy Images`
        },
      ]
    },
    {
      label: "experimental segmentation",
      type: "volumes",
      volumes: [
        voi.ngVolume,
        {
          info: {
            type: 'segmentation'
          },
          transform: meta.transform,
          url: `${baseUrl}/tiamat-dev-deploy/internal/ng/bigbrains/tiamat-internal/ng/layers/20261201/B20_${sectionIdStr}.ome.zarr::pipelines/B20/bb1um_layers.json`,
          meta: {
            version: 1,
            bestViewPoints: [{
              type: "enclosed",
              points: BIGBRAIN_XZ.map(([x, z]) => ({
                type: "point",
                value: [x, realYDis, z]
              }))
            }]
          },
          format: "neuroglancer-precomputed",
          insertIndex: 2
        }
      ]
    }
  ]
}

type ViewAsLabel = {
  label: string
  title?: string
  desc?: string
  contributors?: string[]
  links?: { href: string, text: string }[]
}

type PlotlyViewAs = {
  type: "plotly"
  data: PlotlyResponse
} & ViewAsLabel

type VolumesViewAs = {
  type: "volumes"
  volumes: VoiFeature['ngVolume'][]
} & ViewAsLabel

type BaseGeomsvcViewAs = {
  type: "geomsvc"
  url: string
} & ViewAsLabel

type TmpGeomSvcFiber = {
  type: "fiber"
  url: string
  overview: string
  detail: string
} & ViewAsLabel

type CollectionViewAs = {
  type: "collection"
  items: VolumesViewAs[]
} & ViewAsLabel

export type ViewAs = VolumesViewAs | PlotlyViewAs | BaseGeomsvcViewAs | TmpGeomSvcFiber | CollectionViewAs

@Directive({
  selector: '[feature-view-base]',
  exportAs: 'featureViewBase'
})
export class FeatureViewBase {

  public BUSY_NS = {
    ADD_VOI: "ADD_VOI",
    REFRESH: "REFRESH"
  } as const

  /**
   * Casts an untyped template value (e.g. the `any`-typed value of a
   * `<mat-select>`) to the {@link ViewAs} union so the template type-checker
   * can narrow it under `@switch (opt.type)`.
   */
  asViewAs(_opt: unknown): _opt is ViewAs {
    return true
  }

  isBaseGeomSvcViewAs(opt: unknown): opt is BaseGeomsvcViewAs {
    return (opt as any)['type'] === "geomsvc"
  }

  getResViewAs(feat: Feature) {
    return this.sapi.v3Get("/feature/{feature_id}/resources", {
      path: {
        feature_id: feat.id
      }
    }).pipe(
      switchMap(res => {
        const geomSvcDir = res[GEOM_DIR_KEY]
        const _get = (type: "meta.json" | "info") => (baseurl: string) => {
          return from(
            fetch(`${baseurl}/${type}`)
              .then(res => {
                if (!res.ok) {
                  throw new Error(`Error: ${res.statusText}`)
                }
                return res.json()
              })
              .then(value => {
                return {
                  path: baseurl,
                  type: type,
                  value: value,
                }
              })
          ).pipe(
            catchError(() => of({
              path: baseurl,
              type: type,
              value: null,
            }))
          )
        }
        const _getInfo = _get("info")
        const _getMeta = _get("meta.json")

        const passthroughs = (geomSvcDir['passthrough'] || [])

        // one observable per passthrough, each resolving its own urls
        const passthroughObs = passthroughs.map(passthrough => {
          const urlObs = passthrough.urls
            .flatMap(url => [_getInfo(url.path), _getMeta(url.path)])

          // forkJoin([]) completes without emitting, so guard empty urls
          const metaArr$ = urlObs.length
            ? forkJoin(urlObs)
            : of([] as { path: string, type: "meta.json" | "info", value: any }[])

          return metaArr$.pipe(
            map(metaArr => {
              const getValue = (type: "info" | "meta.json") => (url: string) =>
                metaArr.find(u => u.path === url && u.type === type)?.value
              const getInfo = getValue("info")
              const getMeta = getValue("meta.json")

              const someMeta = metaArr.find(v => v.type === "meta.json" && v.value)?.value

              const col: VolumesViewAs = {
                label: passthrough.modality,
                type: 'volumes',
                volumes: []
              }
              for (const url of passthrough.urls) {
                const info = getInfo(url.path)
                const meta = getMeta(url.path)
                if (info) {
                  col.volumes.push({
                    format: "neuroglancer-precomputed",
                    info,
                    transform: (meta || someMeta)['transform'],
                    url: url.path,
                    meta: meta || someMeta,
                  })
                }
              }
              return col.volumes.length ? [col] : []
            })
          )
        })

        // combine all passthroughs into a single emission of VolumesViewAs[]
        return passthroughObs.length
          ? forkJoin(passthroughObs).pipe(map(cols => cols.flat()))
          : of([] as VolumesViewAs[])
      }),
    )
  }

  getGeomViewAs(feat: Feature) {
    return this.sapi.v3Get("/spatial/geometry/{uuid}", {
      path: {
        uuid: feat.id
      }
    })
  }

  nsBusy$ = new BehaviorSubject<Record<string, boolean>>({})
  busy$ = this.nsBusy$.pipe(
    scan((acc, curr) => ({ ...acc, ...curr })),
    map(record => Object.values(record).some(flag => !!flag))
  )

  setBusy(namespace: string, flag: boolean) {
    this.nsBusy$.next({
      [namespace]: flag
    })
  }

  #inputFeature$ = new BehaviorSubject<Feature | SimpleCompoundFeature | null>(null)
  #feature$ = this.#inputFeature$.pipe(
    switchMap(feat => {
      if (!feat) {
        return of(null)
      }
      this.setBusy(this.BUSY_NS.REFRESH, true)
      return this.sapi.getV3FeatureDetailWithId(feat.id).pipe(
        tap(() => this.setBusy(this.BUSY_NS.REFRESH, false))
      )
    }),
    shareReplay(1),
  )
  exportedFeature$ = this.#feature$
  @Input()
  set feature(val: Feature | SimpleCompoundFeature) {
    this.#inputFeature$.next(val)
  }

  #extraParams = new BehaviorSubject<ExtraParams>(null)
  @Input()
  set extraParams(val: ExtraParams) {
    this.#extraParams.next(val)
  }

  #featureId = this.#feature$.pipe(
    map(f => f.id)
  )

  #featureDetail$ = this.#featureId.pipe(
    switchMap(fid => {
      this.setBusy(BUSY_NS.DETAIL, true)
      return this.sapi.getV3FeatureDetailWithId(fid).pipe(
        finalize(() => this.setBusy(BUSY_NS.DETAIL, false))
      )
    }),
  )

  #warnings$ = this.#feature$.pipe(
    switchMap(() => concat(
      of([] as string[]),
      this.#featureDetail$.pipe(
        catchError(() => of(null)),
        map(notQuiteRight),
      )
    ))
  )

  #isConnectivity$ = this.#feature$.pipe(
    map(v => v.category === "connectivity")
  )

  #additionalParams$: Observable<Record<string, string>> = this.#isConnectivity$.pipe(
    withLatestFrom(
      this.#extraParams.pipe(
        map(params => params?.regions)
      )
    ),
    map(([isConnectivity, selectedRegions]) => isConnectivity
      ? { "regions": (selectedRegions || []).map(r => r.name).join(" ") }
      : {})
  )

  #plotlyInput$ = combineLatest([
    this.#featureId,
    this.darktheme$,
    this.#additionalParams$,
  ]).pipe(
    debounceTime(16),
    map(([id, darktheme, additionalParams]) => ({ id, darktheme, additionalParams })),
    distinctUntilChanged((o, n) => o.id === n.id && o.darktheme === n.darktheme),
    shareReplay(1),
  )

  #plotly$: Observable<PlotlyResponse | null> = this.#plotlyInput$.pipe(
    switchMap(({ id, darktheme, additionalParams }) => {
      if (!id) {
        return of(null)
      }
      this.setBusy(BUSY_NS.PLOTLY, true)
      return concat(
        of(null),
        this.sapi.getFeaturePlot(
          id,
          {
            template: darktheme ? 'plotly_dark' : 'plotly_white',
            ...additionalParams
          }
        ).pipe(
          catchError(() => of(null)),
        )
      ).pipe(
        finalize(() => this.setBusy(BUSY_NS.PLOTLY, false)),
      )
    }),
    shareReplay(1),
  )

  #viewAs$ = combineLatest([
    this.#plotly$.pipe(
      map(data => {
        if (data) {
          return [{ data, type: "plotly", label: "Plot" }] as PlotlyViewAs[]
        }
        return []
      })
    ),
    this.#feature$.pipe(
      map(feat => {
        if (isVoiData(feat) && feat["ngVolume"]) {
          return [{
            label: "Image",
            type: "volumes",
            volumes: [feat["ngVolume"]]
          }] as VolumesViewAs[]
        }
        return []
      })
    ),
    this.#feature$.pipe(
      switchMap(feat => {
        if (!isVoiData(feat)) {
          return of([])
        }
        return from(findViewAsCpn(feat))
      })
    ),
    this.#feature$.pipe(
      switchMap(feat => {
        if (!feat) {
          return of([])
        }
        if (feat.id === "494818fa-9126-4432-a167-52ff02534a8b--icbm152") {
          
          return of([
            {
              type: "fiber",
              label: "sample fiber visualization",
              url: "dp-reference-atlas-data/temp/geomsvc-data/20261023-fiber-showcase/sub-Chenonceau_space-MNI152NLin2009cAsym_model-global-tractography_desc-deep-white-matter-atlas.rasmm.trx",
              // https://data-proxy.ebrains.eu/api/v1/buckets/2025-05-15-test-bucket/20261029-gkg-ds-test/sub-Chenonceau_space-MNI152NLin2009cAsym_model-global-tractography_desc-deep-white-matter-atlas.rasmm.trx.gkgds.zip
              overview: 'dp-ingsvc-xgui3783/20261102-trx-gkg-ds-manifest/out.trx.zip',
              detail: 'dp-reference-atlas-data/temp/geomsvc-data/20261023-fiber-showcase/sub-Chenonceau_space-MNI152NLin2009cAsym_model-global-tractography_desc-deep-white-matter-atlas.rasmm.trx',
            } as TmpGeomSvcFiber
          ])
        }
        return this.getGeomViewAs(feat).pipe(
          map(res => {
            const geomSvcDir = res[GEOM_DIR_KEY]
            

            return geomSvcDir['ingArtfactsUrls']
              // TODO: replace with a proper modality-based filter.
              // For now, exclude tsv sources by their url suffix.
              .filter(url => !url.replace(/\/$/, '').endsWith('/tsv'))
              .map(url => {
                return {
                  url,
                  type: "geomsvc",
                  label: `Loading ...`
                } as BaseGeomsvcViewAs
              })
          }),
          catchError(() => of([]))
        )
      }),
    ),
    this.#feature$.pipe(
      switchMap(f => {
        if (!f) {
          return of([])
        }
        this.setBusy(BUSY_NS.RES, true)
        return this.getResViewAs(f).pipe(
          catchError(() => of([])),
          finalize(() => this.setBusy(BUSY_NS.RES, false),)
        )
      }),
    )
  ]).pipe(
    startWith([] as ViewAs[][]),
    map(opts => [
      ...opts.flatMap(v => v),
      // {
      //   label: "debug fiber",
      //   type: "fiber",
      //   uuid: "foobar",
      // } as FiberViewAs
    ])
  )

  #detailLinks = this.#feature$.pipe(
    switchMap(() => concat(
      of([] as string[]),
      this.#featureDetail$.pipe(
        catchError(() => of(null as null)),
        map(val => (val?.link || []).map(l => l.href))
      )
    ))
  )

  additionalLinks$ = this.#detailLinks.pipe(
    distinctUntilChanged((o, n) => o.length == n.length),
    withLatestFrom(this.#feature$),
    map(([links, feature]) => {
      const set = new Set((feature.link || []).map(v => v.href))
      return links.filter(l => !set.has(l))
    })
  )

  downloadLink$ = this.sapi.sapiEndpoint$.pipe(
    switchMap(endpoint => this.#featureId.pipe(
      map(featureId => `${endpoint}/feature/${featureId}/download`),
      shareReplay(1)
    ))
  )
  #featureDesc$ = this.#feature$.pipe(
    switchMap(() => concat(
      of(null as string),
      this.#featureDetail$.pipe(
        map(v => v?.desc),
        catchError((err) => {
          let errortext = 'Error fetching feature instance'

          if (err.error instanceof Error) {
            errortext += `:\n\n${err.error.toString()}`
          } else {
            errortext += '!'
          }
          return of(errortext)
        }),
      )
    ))
  )

  #featureContributors$ = concat(
    of([] as string[]),
    this.#featureDetail$.pipe(
      map(f => f.contributors)
    )
  )

  #derivedFeatProps$ = combineLatest([
    this.#warnings$,
    this.additionalLinks$,
    this.downloadLink$,
    this.#featureDesc$,
    this.#featureContributors$,
  ]).pipe(
    map(([warnings, additionalLinks, downloadLink, desc, contributors]) => {
      return {
        warnings, additionalLinks, downloadLink, desc, contributors
      }
    })
  )


  #baseView$ = combineLatest([
    this.#feature$,
    this.busy$,
    this.#derivedFeatProps$
  ]).pipe(
    map(([feature, busy, { warnings, additionalLinks, downloadLink, desc, contributors }]) => {
      return {
        featureId: feature?.id,
        name: feature?.name,
        links: feature?.link || [],
        category: feature?.category === 'Unknown category'
          ? `Feature: other`
          : `Feature: ${feature?.category}`,
        busy,
        warnings,
        additionalLinks,
        downloadLink,
        desc,
        contributors,
      }
    })
  )

  view$ = combineLatest([
    this.#baseView$,
    this.expmtalSvc.showExperimentalFlag$,
    this.#viewAs$
  ]).pipe(
    map(([baseview, showExperimentalFlag, viewAs]) => {
      return {
        ...baseview,
        viewAs,
        showExperimentalFlag
      }
    })
  )

  constructor(
    protected sapi: SAPI,
    @Inject(DARKTHEME) protected darktheme$: Observable<boolean>,
    private expmtalSvc: ExperimentalService,
  ) {

  }

}