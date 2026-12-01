import { TestBed } from "@angular/core/testing"
import { MockStore, provideMockStore } from "@ngrx/store/testing"
import { NEVER } from "rxjs"
import { Injector } from "@angular/core"
import { UserLayerService } from "./service"
import { RouterService } from "src/routerModule/router.service"
import { AtlasWorkerService } from "src/atlasViewer/atlasViewer.workerService.service"
import { MatSnackBar } from "src/sharedModules/angularMaterial.exports"
import { ToolbarWidgetSvc } from "src/atlasComponents/toolbarWidget/toolbarWidget.service"
import { atlasAppearance } from "src/state"

const OVERLAY_LAYER_KEY = "x-overlay-layer"
const OVERLAY_LAYER_PROTOCOL = `${OVERLAY_LAYER_KEY}://`

describe("> service.ts", () => {
  describe("> UserLayerService", () => {

    let setCustomRouteSpy: jasmine.Spy
    let ngLayerTuneOrig: unknown

    beforeEach(() => {
      // processRemoteNii -> getShader reads these off globalThis['ngLayerTune']
      ngLayerTuneOrig = (globalThis as Record<string, unknown>)['ngLayerTune']
      ;(globalThis as Record<string, unknown>)['ngLayerTune'] = {
        parseColorMapFromStr: (cm: string) => cm,
        encodeShader: () => "",
      }

      setCustomRouteSpy = jasmine.createSpy("setCustomRoute")

      TestBed.configureTestingModule({
        providers: [
          provideMockStore(),
          UserLayerService,
          {
            provide: RouterService,
            useValue: {
              // prevent the constructor subscription from feeding handleUserInput
              customRoute$: NEVER,
              setCustomRoute: setCustomRouteSpy,
            }
          },
          {
            provide: AtlasWorkerService,
            useValue: {}
          },
          {
            provide: MatSnackBar,
            useValue: { open: () => {} }
          },
          {
            provide: ToolbarWidgetSvc,
            useValue: { addNewWidget: () => {}, rmWidget: () => {} }
          },
          {
            provide: Injector,
            useValue: Injector.create({ providers: [] })
          },
        ]
      })

      const mockStore = TestBed.inject(MockStore)
      mockStore.overrideSelector(atlasAppearance.selectors.customLayers, [])
    })

    afterEach(() => {
      ;(globalThis as Record<string, unknown>)['ngLayerTune'] = ngLayerTuneOrig
    })

    it("> can be init", () => {
      const service = TestBed.inject(UserLayerService)
      expect(service).toBeTruthy()
    })

    describe("> processOverlayPath", () => {

      it("> sanitizes `::` to `__dblcol__` when persisting the overlay layer key in the custom route", async () => {
        const service = TestBed.inject(UserLayerService)

        // inner source resolves via processRemoteNii, so no network is hit
        const innerSrc = "nifti://http://example.com/test::foo"
        await service.processOverlayPath(`${OVERLAY_LAYER_PROTOCOL}${innerSrc}`)

        expect(setCustomRouteSpy).toHaveBeenCalledWith(
          OVERLAY_LAYER_KEY,
          "nifti://http://example.com/test__dblcol__foo"
        )
      })

      it("> leaves sources without `::` untouched", async () => {
        const service = TestBed.inject(UserLayerService)

        const innerSrc = "nifti://http://example.com/test"
        await service.processOverlayPath(`${OVERLAY_LAYER_PROTOCOL}${innerSrc}`)

        expect(setCustomRouteSpy).toHaveBeenCalledWith(
          OVERLAY_LAYER_KEY,
          "nifti://http://example.com/test"
        )
      })
    })
  })
})
