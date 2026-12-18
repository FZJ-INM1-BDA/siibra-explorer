import { Component, CUSTOM_ELEMENTS_SCHEMA, Inject, inject } from "@angular/core";
import { MAT_DIALOG_DATA } from "src/sharedModules/angularMaterial.exports"
import { ARIA_LABELS, CONST } from 'common/constants'
import { BehaviorSubject, combineLatest, concat, of, timer } from "rxjs";
import { map, take } from "rxjs/operators";
import { MediaQueryDirective } from "src/util/directives/mediaQuery.directive";
import { Action } from "src/util/types";
import { CommonModule } from "@angular/common";
import { AngularMaterialModule } from "src/sharedModules";
import { IconComponent } from "src/sharedModules/icon";
import { ExperimentalFlagDirective } from "src/experimental/experimental-flag.directive";
import { PtcldUI } from "../ptcld/ptcld.component";
import { FiberUI } from "../fiber/fiber.component";
import { TRXGroupSelector } from "src/features/trx/trxGrpSel/trxGrpSel.component";
import { DPTRXToUIPipe } from "src/features/trx/uiUrl.pipe";
import { ShareModule } from "src/share";
import { GiiCmUI } from "../giiCm/giiCm.component";

export type UserLayerInfoData = {
  layerName: string
  filename: string
  warning: string[]
  actions?: Action[]
  meta?: any
}

@Component({
  selector: `sxplr-userlayer-info`,
  templateUrl: './userlayerInfo.template.html',
  styleUrls: [
    './userlayerInfo.style.scss'
  ],
  hostDirectives: [
    MediaQueryDirective
  ],
  standalone: true,
  imports: [
    CommonModule,
    AngularMaterialModule,
    IconComponent,
    ExperimentalFlagDirective,
    PtcldUI,
    FiberUI,
    TRXGroupSelector,
    DPTRXToUIPipe,
    ShareModule,
    GiiCmUI,
  ],
  schemas: [
    CUSTOM_ELEMENTS_SCHEMA,
  ]
})

export class UserLayerInfoCmp {

  private readonly mediaQuery = inject(MediaQueryDirective)

  ARIA_LABELS = ARIA_LABELS
  CONST = CONST
  public HIDE_NG_TUNE_CTRL = {
    ONLY_SHOW_OPACITY: 'text_mode,export-mode,lower_threshold,higher_threshold,brightness,contrast,colormap,hide-threshold-checkbox,hide-zero-value-checkbox'
  }

  constructor(
    @Inject(MAT_DIALOG_DATA) public data: UserLayerInfoData
  ){

  }

  #showMore = new BehaviorSubject(false)

  view$ = concat(
    timer(1000).pipe(
      take(1),
      map(() => null as { showMore: boolean, compact: boolean })
    ),
    combineLatest([
      this.#showMore,
      concat(
        of(null as MediaQueryDirective),
        this.mediaQuery.mediaBreakPoint$.pipe(
          map(val => val >= 2)
        ),
      )
    ]).pipe(
      map(([ showMore, compact ]) => ({
        showMore,
        compact,
      }))
    )
  )

  toggleShowMore(){
    this.#showMore.next(!this.#showMore.value)
  }
}
