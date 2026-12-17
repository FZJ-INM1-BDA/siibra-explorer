import { DragDropModule } from '@angular/cdk/drag-drop'
import { CommonModule, DOCUMENT } from "@angular/common";
import { APP_INITIALIZER, NgModule } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { AngularMaterialModule } from 'src/sharedModules'
import { AtlasViewer } from "./atlasViewer/atlasViewer.component";
import { ComponentsModule } from "./components/components.module";
import { LayoutModule } from "./layouts/layout.module";
import { UIModule } from "./ui/ui.module";

import { provideHttpClient, withInterceptorsFromDi } from "@angular/common/http";
import { AtlasWorkerService } from "./atlasViewer/atlasViewer.workerService.service";
import { WINDOW_MESSAGING_HANDLER_TOKEN } from 'src/messaging/types'

import { DialogService } from "./services/dialogService.service";
import { UIService } from "./services/uiService.service";
import { ClickInterceptor, CLICK_INTERCEPTOR_INJECTOR, UtilModule } from "src/util";
import { SpotLightModule } from 'src/spotlight/spot-light.module'
import { TryMeComponent } from "./ui/tryme/tryme.component";
import { InterSpaceCoordXformSvc } from "src/atlasComponents/sapi/core/space/interSpaceCoordXform.service";
import { PluginModule } from './plugin/plugin.module';
import { LoggingModule } from './logging/logging.module';
import { AuthService } from './auth'

import { ClickInterceptorService } from './glue';
import { TOS_OBS_INJECTION_TOKEN } from './ui/kgtos';
import { MesssagingModule } from './messaging/module';
import { ViewerModule } from './viewerModule';
import { CookieModule } from './ui/cookieAgreement/module';
import { KgTosModule } from './ui/kgtos/module';
import { MessagingGlue } from './messagingGlue';
import { QuickTourModule } from './ui/quickTour';
import { Observable, of } from 'rxjs';
import { CANCELLABLE_DIALOG, CANCELLABLE_DIALOG_OPTS } from './util/interfaces';
import { NotSupportedCmp } from './notSupportedCmp/notSupported.component';
import {
  RootStoreModule,
  getStoreEffects,
} from "./state"
import { DARKTHEME } from './util/injectionTokens';
import { EffectsModule } from '@ngrx/effects';

// TODO check if there is a more logical place import put layerctrl effects ts
import { LayerCtrlEffects } from './viewerModule/nehuba/layerCtrl.service/layerCtrl.effects';
import { NehubaNavigationEffects } from './viewerModule/nehuba/navigation.service/navigation.effects';
import { CONST } from "common/constants"
import { ViewerCommonEffects } from './viewerModule';
import { environment } from './environments/environment';
import { SAPI } from './atlasComponents/sapi';
import { GET_ATTR_TOKEN, GetAttr, LABEL_EVENT_TRIGGER, LblEventSvc, SXPLR_CONF_TOKEN, SxplrConf } from './util/constants';
import { KCodeModule } from "./experimental/experimental.module"
import { FreeModeModule } from './freeModeModule';
import { SxplrSnackBarSvc } from './components';
import { SxplrOverlaySvc } from './components/overlay';
import { SeasonalModule } from './seasonal/seasonal.module';

@NgModule({
  imports: [
    FormsModule,
    CommonModule,
    LayoutModule,
    ComponentsModule,
    DragDropModule,
    UIModule,
    AngularMaterialModule,
    UtilModule,
    PluginModule,
    LoggingModule,
    MesssagingModule,
    ViewerModule,
    SpotLightModule,
    CookieModule,
    KgTosModule,
    QuickTourModule,
    FreeModeModule,
    EffectsModule.forRoot([
      ...getStoreEffects(),
      LayerCtrlEffects,
      NehubaNavigationEffects,
      ViewerCommonEffects,
    ]),
    RootStoreModule,
    KCodeModule,
    SeasonalModule,
  ],
  declarations: [
    AtlasViewer,
    NotSupportedCmp,
    TryMeComponent,
    /* directives */
  ],
  providers: [
    AtlasWorkerService,
    AuthService,
    DialogService,
    UIService,
    InterSpaceCoordXformSvc,
    ClickInterceptorService,
    SxplrSnackBarSvc,
    SxplrOverlaySvc,
    {
      provide: CANCELLABLE_DIALOG,
      useFactory: (uiService: UIService) => {
        return (message: string, option: CANCELLABLE_DIALOG_OPTS) => {
          const actionBtn = {
            type: 'mat-stroked-button',
            color: 'default',
            dismiss: true,
            text: 'Cancel',
            ariaLabel: 'Cancel'
          }
          const data = {
            content: message,
            config: {
              sameLine: true
            },
            actions: [ actionBtn ]
          }
          const { userCancelCallback, ariaLabel } = option
          const dialogRef = uiService.showDialog(data, {
            hasBackdrop: false,
            position: { top: '5px'},
            ariaLabel
          })

          dialogRef.afterClosed().subscribe(closeReason => {
            if (closeReason && closeReason.programmatic) return
            if (closeReason && closeReason === actionBtn) return userCancelCallback()
            if (!closeReason) return userCancelCallback()
          })

          return () => {
            dialogRef.close({ userInitiated: false, programmatic: true })
          }
        } 
      },
      deps: [ UIService ]
    },
    {
      provide: TOS_OBS_INJECTION_TOKEN,
      useValue: of(CONST.KG_TOS)
    },

    {
      provide: CLICK_INTERCEPTOR_INJECTOR,
      useFactory: (clickIntService: ClickInterceptorService) => {
        return {
          deregister: clickIntService.deregister.bind(clickIntService),
          register: (fn: (arg: any) => boolean, config?) => {
            if (config?.last) {
              clickIntService.register(fn)
            } else {
              clickIntService.register(fn, {
                first: true
              })
            }
          }
        } as ClickInterceptor
      },
      deps: [
        ClickInterceptorService
      ]
    },
    {
      provide: WINDOW_MESSAGING_HANDLER_TOKEN,
      useClass: MessagingGlue
    },
    /**
     * globals
     */
    {
      provide: APP_INITIALIZER,
      useFactory: () => {
        const flagSymbol = Symbol("show ui symbol")
        window['sxplr'] = {
          showNgUi() {
            if (window[flagSymbol]) {
              throw Error("Already showing ng ui")
            }
            window[flagSymbol] = true
            document.body.setAttribute('show-ng-ui', 'foo')
            for (const href of ["vanilla_styles.css", "vanillaMain.css"]) {
              const styleEl = document.createElement('link')
              styleEl.rel = "stylesheet"
              styleEl.href = href
              document.body.appendChild(styleEl)
            }
            const viewer = window['viewer']
            if (viewer) {
              viewer.uiConfiguration.showUIControls.value = true
            }
          }
        }
        return () => Promise.resolve()
      },
      multi: true,
      deps: []
    },
    {
      provide: APP_INITIALIZER,
      useFactory: (authSvc: AuthService, _darktheme$: Observable<boolean>) => {
        authSvc.authReloadState()
        return () => Promise.resolve()
      },
      multi: true,
      deps: [ AuthService, DARKTHEME ]
    },
    {
      provide: GET_ATTR_TOKEN,
      useFactory: (document: Document) => {
        return (attr: string) => {
          const rootEl = document.querySelector("atlas-viewer")
          return rootEl?.getAttribute(attr)
        }
      },
      deps: [ DOCUMENT ]
    },
    {
      provide: APP_INITIALIZER,
      useFactory: (sapi: SAPI, getAttr: GetAttr) => {
        const overwriteSapiUrl = getAttr(CONST.OVERWRITE_SAPI_ENDPOINT_ATTR)
        const { SIIBRA_API_ENDPOINTS } = environment
        const endpoints = (overwriteSapiUrl && [ overwriteSapiUrl ]) || SIIBRA_API_ENDPOINTS.split(',')
        return async () => {
          try {
            const url = await SAPI.VerifyEndpoints(endpoints)
            sapi.verifiedSapiEndpoint$.next(url)
            sapi.verifiedSapiEndpoint$.complete()
          } catch (e) {
            SAPI.ErrorMessage = e.toString()
          }
        }
      },
      multi: true,
      deps: [ SAPI, GET_ATTR_TOKEN ]
    },
    {
      provide: LABEL_EVENT_TRIGGER,
      useFactory: (svc: LblEventSvc) => {
        return (labels: string[]) => svc.labels$.next(labels)
      },
      deps: [ LblEventSvc ]
    },
    {
      provide: SXPLR_CONF_TOKEN,
      useFactory: (getAttr: GetAttr) => {
        const hidePopup = getAttr(CONST.HIDE_POPUP_ATTR)
        const hideLogin = getAttr(CONST.HIDE_LOGIN)
        return async () => {
          return {
            HIDE_POPUP: !!hidePopup,
            HIDE_LOGIN: !!hideLogin,
          } as SxplrConf
        }
      },
      deps: [GET_ATTR_TOKEN]
    },
    LblEventSvc,
    provideHttpClient(withInterceptorsFromDi()),
  ],
  bootstrap: [
    AtlasViewer,
  ]
})

export class MainModule {}
