import { Injectable, Injector, OnDestroy } from "@angular/core"
import { select, Store } from "@ngrx/store"
import { forkJoin, from, Subscription } from "rxjs"
import { distinctUntilChanged, filter, map, take, pairwise } from "rxjs/operators"
import {
  linearTransform,
  TVALID_LINEAR_XFORM_DST,
  TVALID_LINEAR_XFORM_SRC,
} from "src/atlasComponents/sapi/core/space/interspaceLinearXform"
import { AtlasWorkerService } from "src/atlasViewer/atlasViewer.workerService.service"
import { RouterService } from "src/routerModule/router.service"
import * as atlasAppearance from "src/state/atlasAppearance"
import { getOpacityFromMeta, getShader, getShaderFromMeta, noop, QuickHash } from "src/util/fn"
import { getExportNehuba, getUuid } from "src/util/fn"
import { translateV3Entities } from "src/atlasComponents/sapi/translateV3"
import { MetaV1Schema } from "src/atlasComponents/sapi/typeV3"
import { AnnotationLayer } from "src/atlasComponents/annotations"
import { rgbToHex } from 'common/util'
import { MAT_DIALOG_DATA, MatSnackBar } from "src/sharedModules/angularMaterial.exports"
import { arrayEqual } from "src/util/array"
import { atlasSelection } from "src/state"
import { Action } from "src/util/types"
import { getPositionOrientation } from "../util"
import { VOXEL_SIZE_MAP } from "../constants"
import { IDS } from "src/atlasComponents/sapi"
import { ToolbarWidgetSvc } from "src/atlasComponents/toolbarWidget/toolbarWidget.service"
import { UserLayerInfoCmp } from "./userlayerInfo/userlayerInfo.component"
import { RM_TOOLBAR_WIDGET } from "src/atlasComponents/toolbarWidget/consts"
import { ToolbarWidget } from "src/atlasComponents/toolbarWidget/toolbarWidget.component"

type LayerOption = Omit<atlasAppearance.const.OldNgLayerCustomLayer, "clType" | "id" | "source"> | Omit<atlasAppearance.const.NewNgLayerOption, "id" | "clType">

type Meta = {
  messages?: string[]
  filename: string
  min?: number
  max?: number
} & Record<string, any>

const OVERLAY_LAYER_KEY = "x-overlay-layer"
const OVERLAY_LAYER_SEP = ","
const OVERLAY_LAYER_PROTOCOL = `${OVERLAY_LAYER_KEY}://`
const SUPPORTED_PREFIX = ["nifti://", "precomputed://", "zarr://", "n5://", "swc://", "deepzoom://"] as const
const INGSVC_PTCLD = "ingsvc-ptcld://"
const INGSVC_FIBER = "ingsvc-fiber://"
const DP_TRX = "dp-trx://"
type ValidProtocol = typeof SUPPORTED_PREFIX[number]
type ValidInputTypes = File | string | File[]

type ProcessorOutput = {
  option?: LayerOption
  url?: string
  protocol?: ValidProtocol
  meta: Meta
  actions?: Action[]
  cleanup: () => void
}
type ProcessResource = {
  matcher: (input: ValidInputTypes) => Promise<boolean>
  processor: (input: ValidInputTypes) => Promise<ProcessorOutput[]>
}

const SOURCE_PROCESSOR: ProcessResource[] = []
function RegisterSource(matcher: ProcessResource['matcher']) {
  return (target: Record<string, any>, propertyKey: string, _descriptor: PropertyDescriptor) => {
    SOURCE_PROCESSOR.push({
      matcher,
      processor: target[propertyKey],
    })
  }
}


@Injectable({
  providedIn: 'root'
})
export class UserLayerService implements OnDestroy {

  static VerifyUrl(source: string) {
    for (const prefix of SUPPORTED_PREFIX) {
      if (source.includes(prefix)) return
    }
    throw new Error(
      `source: ${source} does not start with supported prefixes ${SUPPORTED_PREFIX}`
    )
  }

  async processSwcText(swcText: string, url: string, filename: string = "swc file"): ReturnType<ProcessResource['processor']> {
    const messages = [`The swc rendering is experimental. Please contact us on any feedbacks. `]
    let src: TVALID_LINEAR_XFORM_SRC
    const dst: TVALID_LINEAR_XFORM_DST = "NEHUBA"
    if (/ccf/i.test(swcText)) {
      src = "CCF_V2_5"
      messages.push(`CCF detected, applying applying CCF v2.5 transformation.`)
    } else if (/https:\/\/mouselight\.janelia\.org/.test(swcText)) {
      src = "CCF_V2_5"
      messages.push(`janelia mouselight detected, applying CCF v2.5 transformation.`)
    }
    if (!src) {
      messages.push(`no known space detected. Applying default transformation.`)
    }

    const xform = await linearTransform(src, dst)

    return [{
      option: {
        legacySpecFlag: "old",
        type: 'segmentation',
        transform: xform,
        segments: ["1"],
      },
      url,
      protocol: "swc://",
      meta: {
        filename: filename,
        messages,
      },
      cleanup: () => url.startsWith("blob") && URL.revokeObjectURL(url)
    }]
  }

  @RegisterSource(
    async input => input instanceof File && input.name.endsWith(".swc")
  )
  async processSwc(file: File): ReturnType<ProcessResource['processor']> {
    const url = URL.createObjectURL(file)
    const swcText = await file.text()
    return await this.processSwcText(swcText, url, file.name)
  }

  async #processUnpackedNiiBuf(buf: ArrayBuffer, file: File): ReturnType<ProcessResource['processor']> {
    const { result } = await this.worker.sendMessage({
      method: "PROCESS_NIFTI",
      param: {
        nifti: buf,
      },
      transfers: [buf],
    })
    const { buffer, meta } = result
    const url = URL.createObjectURL(new Blob([buffer]))
    const type = file.name.includes(".label.nii")
      ? 'segmentation'
      : 'image'
    return [{
      protocol: 'nifti://',
      url,
      option: {
        legacySpecFlag: "old",
        type,
        shader: getShader({
          colormap: "magma",
          lowThreshold: meta.min || 0,
          highThreshold: meta.max || 1,
          opacity: 0.5
        })
      },
      meta: {
        filename: file.name,
        messages: meta.warning,
        ...meta
      },
      cleanup: () => URL.revokeObjectURL(url)
    }]
  }

  @RegisterSource(
    async input => Array.isArray(input)
      && input.length === 2
      && input.every(i =>
        i instanceof File
        && (
          i.name.endsWith(".gii")
          || i.name.endsWith(".gii.gz")
        )
      )
      && ["_hemi-L_", "_hemi-R_"].every(hemi => input.some(i => i.name.includes(hemi)))
  )
  async processGii(files: File[]): Promise<ProcessorOutput[]> {
    console.log("fooooo??")
    const hemiL = files.find(file => file.name.includes("_hemi-L_"))
    const hemiR = files.find(file => file.name.includes("_hemi-R_"))
    if (!hemiL || !hemiR) {
      throw new Error(`Error parsing!`)
    }
    const urlL = URL.createObjectURL(hemiL)
    const urlR = URL.createObjectURL(hemiR)

    return [{
      meta: {
        id: 'fsaverage-map',
        filename: '(experimental) rendering if fsaverage',
        threesurfer: {
          urls: {
            urlL,
            urlR,
          }
        }
      },
      cleanup() {
        URL.revokeObjectURL(urlL)
        URL.revokeObjectURL(urlR)
      }
    }]
  }

  @RegisterSource(
    async input => input instanceof File && (
      input.name.endsWith(".nii")
      || input.name.endsWith(".nii.gz")
    )
  )
  async processNifti(file: File) {
    const url = URL.createObjectURL(file)
    const volFlag = await this.store$.pipe(
      select(atlasAppearance.selectors.niiVolRender),
      take(1)
    ).toPromise()

    
    const type = file.name.includes(".label.nii")
    ? 'segmentation'
    : 'image'
    return [{
      protocol: 'nehuba-nifti://',
      url,
      option: {
        legacySpecFlag: "old",
        type,
        shader: getShader({
          colormap: "magma",
          opacity: 0.5,
          lowThreshold: 0,
          highThreshold: 1,
        }),
        ...(volFlag ? {volumeRendering: "on"} : {})
      },
      meta: {
        filename: file.name,
      },
      cleanup: () => URL.revokeObjectURL(url)
    }]
  }
  
  @RegisterSource(
    async input => input instanceof File && input.name.endsWith(".csv")
  )
  async processCsv(file: File) {
    const THRESHOLD = 100_000 // display 200k point max
    
    function parseCsvLine(csvLine: string){
      const rvals = csvLine.split(",").map(v => Number(v.trim())*1e6)
      if (rvals.length !== 3) {
        throw Error(`Expected exactly 3 elements, but got ${rvals.length}: ${rvals}`)
      }
      if (!rvals.every(v => typeof v === "number" && !isNaN(v))) {
        throw Error(`Expected every element is a number, and is not NaN, but untrue: ${rvals}`)
      }
      return rvals
    }
    try {
      const pointClds: number[][] = []
      const stream = file.stream()
      const reader = stream.getReader()
      const decoder = new TextDecoder("utf-8")
      let accumulator = ""
      let counter = 0
      // eslint-disable-next-line no-constant-condition
      while (true) {
        const { done, value } = await reader.read()
        accumulator += decoder.decode(value, {stream: true})
        if (done) {
          break
        }
      }
      const splitAcc = accumulator.split("\n")

      const useMod = Math.ceil(splitAcc.length / THRESHOLD)
    
      for (const line of splitAcc){
        counter += 1
        try {
          if (counter % useMod === 0) {
            const pt = parseCsvLine(line)
            pointClds.push(pt)
          }
        } catch (e) {
          console.error(e)
          continue
        }
      }

      const id = "csv-layer-annot"
    
      const layer = new AnnotationLayer("csv-layer-annot")
      layer.addAnnotation(pointClds.map((triplet, idx) => ({
        id: `${id}-${idx}`,
        type: 'point',
        point: triplet.map(v => v) as [number, number, number]
      })))
      
      return {
        cleanup: () => {
          layer.dispose()
        },
        meta: {
          filename: file.name,
        }
      }
      
    } catch (e) {
      console.log("error", e)
      throw e
    }
  }

  
  @RegisterSource(
    async input => typeof input === "string" && input.startsWith(DP_TRX)
  )
  async processDPTrx(input: string){
    const trimmedInput = input.slice(DP_TRX.length)
    
    const [ bucketname, ...fnames ] = trimmedInput.split("/")
    const fname = fnames.join("/")
    
    return [{
      meta: {
        filename: `trx`,
        dpTrx: {
          uuid: `dp-${bucketname}/${fname}`
        },
        id: 'dp-trx'
      },
      cleanup: noop,
    }]
  }
  
  @RegisterSource(
    async input => typeof input === "string" && input.startsWith(INGSVC_FIBER)
  )
  async processIngSvcFiber(input: string){
    
    const trimmedInput = input.slice(INGSVC_FIBER.length)
    
    const [ bucketname, ...fnames ] = trimmedInput.split("/")
    const fname = fnames.join("/")
    
    return [{
      meta: {
        filename: `fiber`,
        fiber: { bucketname, fname }
      },
      cleanup: noop,
    }]
  }

  @RegisterSource(
    async input => typeof input === "string" && input.startsWith(INGSVC_PTCLD)
  )
  async processIngSvcPtCld(input: string){

    const trimmedInput = input.slice(INGSVC_PTCLD.length)    
    const [ bucketname, ...fnames ] = trimmedInput.split("/")
    const fname = fnames.join("/")

    // const meta = await (await fetch(`${kdeBaseUrl}/meta.json`)).json()
    
    return [
      {
        meta: {
          filename: `ebrains object ${bucketname}/${fname}`,
          ptcld: {
            bucketname,
            fname
          }
        },
        cleanup: noop,
        // protocol: 'precomputed://',
        // url: kdeBaseUrl,
        // option: {
        //   legacySpecFlag: "old",
        //   shader: getShader({ colormap: "magma" }),
        //   type: "image",
        //   transform: meta.transform
        // }
      }
    ]
  }
  /**
   * 
   * http://localhost:8080/#/a:juelich:iav:atlas:v1.0.0:2/t:minds:core:referencespace:v1.0.0:265d32a0-3d84-40a5-926f-bf89f68212b9/p:minds:core:parcellationatlas:v1.0.0:05655b58-3b6f-49db-b285-64b5a0276f83/@:0.0.0.-W000.._eCwg.2-FUe3._-s_W.2_evlu..kxW..7jaA.6VrJ.4cDd~..5Bj/vs:v2-ff011b0b/x-overlay-layer:ingsvc-ptcld:%2F%2Ftest-sept-22%2F2026-09-02-ptcld-test
   * ingsvc-ptcld:%2F%2Ftest-sept-22%2F2026-09-02-ptcld-test
   */

  @RegisterSource(
    async input => typeof input === "string" && input.startsWith(OVERLAY_LAYER_PROTOCOL)
  )
  async processOverlayPath(source: string) {
    const strippedSrcs = source.replace(OVERLAY_LAYER_PROTOCOL, "")
    this.routerSvc.setCustomRoute(OVERLAY_LAYER_KEY, strippedSrcs.replace(/::/g, "__dblcol__"))
    const srcs = strippedSrcs
      .split(OVERLAY_LAYER_SEP)
      .map(src => src.replace(/__dblcol__/g, "::"))
    const clonedSrcs = [...srcs]
    const trimSrc = (src: string) => {
      const idx = clonedSrcs.indexOf(src)
      if (idx < 0) {
        return clonedSrcs
      }
      clonedSrcs.splice(idx, 1)
      return clonedSrcs
    }
    const allOutputs: ProcessorOutput[] = []
    for (const src of srcs) {
      const outputs = await this.#processInput(src)
      const fixedOutputs = outputs.map(({ cleanup, ...rest }) => {
        return {
          ...rest,
          cleanup: () => {
            cleanup()
            const trimmedSrc = trimSrc(src)
            const newKey = trimmedSrc.length === 0 ? null : trimmedSrc.join(OVERLAY_LAYER_SEP)
            this.routerSvc.setCustomRoute(OVERLAY_LAYER_KEY, newKey || '')
          }
        }
      })
      allOutputs.push(...fixedOutputs)
    }
    return allOutputs
  }
  @RegisterSource(
    async input => typeof input === "string" && input.startsWith("nifti://")
  )
  async processRemoteNii(source: string): Promise<ProcessorOutput[]> {
    const url = source.replace(/^nifti:\/\//, "")
    const defaultOpacity = 0.5
    return [{
      cleanup: noop,
      meta: {
        filename: source,
        messages: [
          `The image may be displayed incorrectly if xyzt_unit header is not set`,
          `The image will not be displayed if the image is in float64`,
        ]
      },
      option: {
        legacySpecFlag: "old",
        shader: getShader({
          colormap: "magma",
          opacity: defaultOpacity,
          // do not automatically remove background
        }),
        opacity: defaultOpacity,
      },
      protocol: "nifti://",
      url
    }]
  }

  @RegisterSource(
    async input => typeof input === "string"
      && SUPPORTED_PREFIX.some(prefix => input.startsWith(prefix))
      // deepzoom has its own processor, which deals with the 2D nature of the volume
      // as well as fetching the affine
      && !input.startsWith("deepzoom://")
  )
  async processPrecomputed(source: string): Promise<ProcessorOutput[]> {
    let protocol: ValidProtocol
    let url: string
    for (const proto of SUPPORTED_PREFIX) {
      if (source.startsWith(proto)) {
        protocol = proto
        url = source.replace(proto, "")
        break
      }
    }

    if (!protocol) {
      throw new Error(`Cannot parse source ${source}`)
    }

    if (protocol === "swc://") {
      const resp = await fetch(url)
      const text = await resp.text()
      return await this.processSwcText(text, url, url)
    }

    const { info, transform, meta } = await forkJoin({
      info: translateV3Entities.cFetch(`${url}/info`).then(res => res.json()),
      transform: translateV3Entities.cFetch(`${url}/transform.json`)
        .then(res => res.json() as Promise<MetaV1Schema["transform"]>)
        .catch(_e => null as MetaV1Schema["transform"]),
      meta: from(
        translateV3Entities.fetchMeta(url)
          .catch(_e => null as MetaV1Schema)
      )
    }).toPromise()
    let type = "image"
    if (info?.type === "segmentation") {
      type = "segmentation"
    }
    if (info?.['@type'] === "neuroglancer_annotations_v1") {
      type = "annotation"
    }
    const actions: Action[] = []

    const _xform = meta?.transform || transform || [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]
    const { mat4, vec3, quat } = await getExportNehuba()
    const xform = mat4.fromValues(..._xform.flatMap(v => v))
    mat4.transpose(xform, xform)
    const rot = mat4.getRotation(quat.create(), xform)
    const translate = mat4.getTranslation(vec3.create(), xform)

    actions.push({
      set: 'iavic',
      icon: 'iavic-rotation',
      action: () => {
        this.store$.dispatch(
          atlasSelection.actions.navigateTo({
            navigation: {
              orientation: Array.from(rot),
              position: Array.from(translate),
            },
            animation: true
          })
        )
      }
    })

    return [{
      cleanup: noop,
      meta: {
        filename: url
      },
      option: {
        legacySpecFlag: "old",
        transform: meta?.transform || transform,
        shader: getShaderFromMeta(meta),
        opacity: getOpacityFromMeta(meta),
        type,
        meta,
      },
      protocol,
      url,
      actions,
    }]
  }

  @RegisterSource(
    async input => typeof input === "string" && input.startsWith("deepzoom://")
  )
  async processDzi(source: string): Promise<ProcessorOutput[]> {
    const url = source.replace("deepzoom://", "")

    let matrix = [
      [1, 0, 0, 0, 0],
      [0, 1, 0, 0, 0],
      [0, 0, 1, 0, 0],
      [0, 0, 0, 1, 0],
    ]

    const messages: string[] = []
    const actions: Action[] = []

    try {

      const [_imgname, dziname] = url.split("/").slice(-2)
      const root = url.split("/").slice(0, -2).join("/")
      const rootname = dziname.replace(/\.dzi$/, '')
      const jsonname = dziname.replace(/_s\d{3}\.dzi$/, '') + ".json"
      const jsonpath = `${root}/${jsonname}`

      const [dzimetadata, jsonResp] = await Promise.all([
        (async () => {
          const dziresp = await fetch(url)
          const dzimetadata = await dziresp.text()
          return dzimetadata
        })(),
        (async () => {
          const resp = await fetch(jsonpath)
          return await resp.json()
        })()
      ])

      const foundSlice = ((jsonResp.slices || []) as Record<string, unknown>[]).find(
        slice => (slice.filename as string).includes(rootname)
      )
      const anchoring = foundSlice?.anchoring as number[]

      const parser = new DOMParser()
      const xml = parser.parseFromString(dzimetadata, "application/xml")
      const size = xml.querySelector("Size")
      const width = Number(size.getAttribute("Width"))
      const height = Number(size.getAttribute("Height"))
      if (width === 0 || isNaN(width)) {
        throw new Error(`dzi xml file error: Width attribute is not a number!`)
      }
      if (height === 0 || isNaN(height)) {
        throw new Error(`dzi xml file error: Height attribute is not a number!`)
      }

      // TODO fetch voxel transform based on .target attribute
      if (!(jsonResp.target in VOXEL_SIZE_MAP)) {
        throw new Error(`${jsonResp.target} cannot be rendered`)
      }
      const { voxelSizes, voxelTransform } = VOXEL_SIZE_MAP[jsonResp.target]

      const thickness = 10

      const [
        m03,
        m13,
        m23,

        m00,
        m10,
        m20,

        m01,
        m11,
        m21,
      ] = anchoring

      const { mat4, vec3, quat } = await getExportNehuba()

      const o = vec3.fromValues(m03, m13, m23)
      const u = vec3.fromValues(m00, m10, m20)
      const v = vec3.fromValues(m01, m11, m21)
      const uxv = vec3.normalize(
        vec3.create(),
        vec3.cross(vec3.create(), u, v)
      )

      const m0 = vec3.scale(vec3.create(), u, 1 / width)
      const m1 = vec3.scale(vec3.create(), v, 1 / height)
      const m2 = vec3.scale(vec3.create(), uxv, thickness)
      const m3 = vec3.sub(vec3.create(), o, voxelTransform)

      vec3.multiply(m3, m3, voxelSizes)

      const _m = [
        [...Array.from(m0), 0],
        [...Array.from(m1), 0],
        [...Array.from(m2), 0],
        [...Array.from(m3), 1],
      ] as number[][]
      const m = mat4.fromValues(..._m.flatMap(v => v))
      const voxelDimension = Array.from(vec3.multiply(vec3.create(), [width, height, 1], voxelSizes)) as number[]
      const { orientation, position } = getPositionOrientation(mat4, vec3, quat, _m, voxelDimension)
      const otherOrientation = quat.rotateZ(quat.create(), orientation, Math.PI)

      actions.push({
        set: "iavic",
        icon: "iavic-rotation",
        action: () => {
          this.store$.dispatch(
            atlasSelection.actions.navigateTo({
              navigation: {
                orientation: Array.from(orientation),
                position: Array.from(position),
              },
              animation: true
            })
          )
        }
      }, {
        set: "iavic",
        icon: "iavic-rotation",
        action: () => {
          this.store$.dispatch(
            atlasSelection.actions.navigateTo({
              navigation: {
                orientation: Array.from(otherOrientation),
                position: Array.from(position),
              },
              animation: true
            })
          )
        }
      })

      mat4.scale(m, m, voxelSizes)
      mat4.transpose(m, m)
      const _matrix: number[] = Array.from(m)
      matrix = [
        _matrix.slice(0, 4),
        _matrix.slice(4, 8),
        _matrix.slice(8, 12),
      ]
      matrix[0].splice(2, 0, 0)
      matrix[1].splice(2, 0, 0)
      matrix[2].splice(2, 0, 0)
      matrix.splice(2, 0, [0, 0, 1, 0, 0])
    } catch (e) {
      messages.push(e.toString())
    }

    return [{
      cleanup: noop,
      meta: {
        filename: `deepzoom://${url}`,
        messages,
      },
      option: {
        legacySpecFlag: "new",
        blend: "default",
        source: {
          url: `deepzoom://${url}`,
          transform: {
            inputDimensions: {
              "x": [1e-9, "m"],
              "y": [1e-9, "m"],
              "c^": [1, ""],
              "": [1e-9, "m"],
            },
            matrix,
            outputDimensions: {
              "x": [1e-9, "m"],
              "y": [1e-9, "m"],
              "c^": [1, ""],
              "z": [1e-9, "m"],
            },
            sourceRank: 3
          }
        },
        type: "image",
        visible: true,
        shader: getShader({ colormap: "rgb" }),
      },
      protocol: "deepzoom://",
      url,
      actions,
    }]
  }

  @RegisterSource(async input => {
    if (input instanceof File && input.name.endsWith(".json")) {
      const JSON_KEYS = [
        // "b",
        // "count",
        // "g",
        // "idx",
        // "name",
        // "r",
        "triplets"
      ]
      const text = await input.text()
      const arr = JSON.parse(text)

      // must be array
      if (!Array.isArray(arr)) {
        console.log(`Parsing PCJson failed. Expected json to be an array.`)
        return false
      }
      const item = arr[0]
      for (const key of JSON_KEYS) {
        if (!item[key]) {
          console.log(`Parsing PCJson failed. ${key} does not exist`)
          return false
        }
      }
      return true
    }
    return false
  })
  async processPCJson(file: File): Promise<ProcessorOutput[]> {
    const arr = JSON.parse(await file.text())
    const layers: AnnotationLayer[] = []
    const selectedTmpl = await this.store$.pipe(
      select(atlasSelection.selectors.selectedTemplate),
      take(1)
    ).toPromise()
    let src: TVALID_LINEAR_XFORM_SRC = null
    if (selectedTmpl.id === IDS.TEMPLATES.AMBA_CCF_V3) {
      src = "QUICKNII_ABA"
    }
    if (selectedTmpl.id === IDS.TEMPLATES.WAXHOLM) {
      src = "QUICKNII_WAXHOLM"
    }
    if (src === null) {
      throw new Error(`selected template is neither allen mouse nor waxholm rat. Cannot view pointcloud`)
    }
    for (const item of arr) {

      const { r, g, b } = item

      const rgbString = [r, g, b].every(v => Number.isInteger(v))
        ? rgbToHex([r, g, b])
        : "#ff0000"

      const id = getUuid()
      const dst = "NEHUBA"
      const xform = await linearTransform(src, dst)
      const layer = new AnnotationLayer(id, rgbString, xform)

      const triplets: number[][] = [item.triplets.slice(0, 3)]
      for (const num of item.triplets as number[]) {
        if (triplets.at(-1).length === 3) {
          triplets.push([num])
          continue
        }
        triplets.at(-1).push(num)
      }

      layer.addAnnotation(triplets.map((triplet, idx) => ({
        id: `${id}-${idx}`,
        type: 'point',
        point: triplet.map(v => v) as [number, number, number]
      })))
      layers.push(layer)
    }
    // TODO also return a custom layer
    // so it can be shown in the overlay
    return [{
      cleanup: () => {
        for (const layer of layers) {
          layer.dispose()
        }
      },
      meta: {
        filename: file.name,
      }
    }]
  }

  @RegisterSource(async input => {
    if (input instanceof File && input.name.endsWith(".pointcloud")) {
      return true
    }
    return false
  })
  async processPtCld(file: File): Promise<ProcessorOutput[]> {

    const text = await file.text()

    const id = getUuid()
    const xform = await linearTransform("CYRIL_PTCLD", "NEHUBA")
    const layer = new AnnotationLayer(id, "#ff0000", xform)

    layer.addAnnotation(text.split("\n").map((line, idx) => ({
      id: `${id}-${idx}`,
      type: "point",
      point: line.split(" ").map(v => parseFloat(v) * 1e6) as [number, number, number],
    })))

    // TODO also return a custom layer
    // so it can be shown in the overlay
    return [{
      cleanup: () => {
        layer.dispose()
      },
      meta: {
        filename: file.name,
      }
    }]
  }

  async #processInput(input: ValidInputTypes): Promise<ProcessorOutput[]> {
    for (const { matcher, processor } of SOURCE_PROCESSOR) {
      if (await matcher(input)) {
        return await processor.apply(this, [input])
      }
    }
  }

  async handleUserInput(input: ValidInputTypes) {
    try {
      const outputs = await this.#processInput(input)
      for (const output of outputs) {
        this.#addLayer(output)
      }

    } catch (e) {
      this.snackbar.open(`Error opening file: ${e.toString()}`, "Dismiss")
    }
    return
  }

  #addedLayer = new Set<string>()
  #addLayer(processedOutput: ProcessorOutput) {
    const { option, protocol, url, meta, cleanup, actions } = processedOutput

    const source = protocol && url && `${protocol}${url}`
    
    const metaId = meta?.id
    let id: string|undefined

    if (source) {
      id = url ? QuickHash.GetHash(url) : getUuid()
      UserLayerService.VerifyUrl(source)
      const layer = {
        id,
        clType: "customlayer/nglayer" as const,
        source,
        meta,
        actions,
        ...option,
      }
      this.store$.dispatch(
        atlasAppearance.actions.addCustomLayers({
          customLayers: [layer],
        })
      )
    }
    
    if (!id && !metaId) {
      return
    }
    if (id && this.#addedLayer.has(id)) {
      return
    }
    if (metaId && this.#addedLayer.has(metaId)) {
      return
    }

    const injector = Injector.create({
      providers: [
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            layerName: id,
            filename: source,
            actions,
            warning: [],
            meta
          }
        },
        {
          provide: RM_TOOLBAR_WIDGET,
          useValue: (_this: ToolbarWidget<UserLayerInfoCmp>) => {
            
            cleanup()
            if (!!metaId) {
              this.#addedLayer.delete(metaId)
            }
            if (!!id) {
              this.#addedLayer.delete(id)
              this.store$.dispatch(
                atlasAppearance.actions.removeCustomLayers({
                  customLayers: [ { id } ]
                })
              )
            }
            this.widgtSvc.rmWidget(_this)
          }
        }
      ],
      parent: this.injector
    })
    if (!!id) {
      this.#addedLayer.add(id)
    }
    if (!!metaId) {
      this.#addedLayer.add(metaId)
    }
    
    this.widgtSvc.addNewWidget(UserLayerInfoCmp, injector)
  }

  #subscription: Subscription[] = []
  constructor(
    private store$: Store,
    private worker: AtlasWorkerService,
    private routerSvc: RouterService,
    private snackbar: MatSnackBar,
    private widgtSvc: ToolbarWidgetSvc,
    private injector: Injector,
  ) {
    this.#subscription.push(
      this.routerSvc.customRoute$.pipe(
        select(v => v[OVERLAY_LAYER_KEY])
      ).pipe(
        distinctUntilChanged(),
        filter(url => !!url)
      ).subscribe(url => {
        const escaped = url.replace(/__dblcol__/g, "::")
        this.handleUserInput(`${OVERLAY_LAYER_PROTOCOL}${escaped}`)
      }),
      this.store$.pipe(
        select(atlasAppearance.selectors.customLayers),
        map(layers => layers.filter(l => l.clType === "customlayer/nglayer")),
        distinctUntilChanged(arrayEqual((o, n) => o.id === n.id)),
        pairwise(),
      ).subscribe(([prev, curr]) => {
        const prevIds = prev.map(v => v.id)
        const newIds = curr.map(v => v.id)
        for (const id of prevIds) {
          if (newIds.includes(id)) {
            continue
          }
        }
      })
    )
  }

  ngOnDestroy(): void {
    while (this.#subscription.length > 0) this.#subscription.pop().unsubscribe()
  }
}
