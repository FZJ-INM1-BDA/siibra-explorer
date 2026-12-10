import { Injectable } from "@angular/core"
import { SxplrParcellation, SxplrRegion, SxplrTemplate } from "src/atlasComponents/sapi/sxplrTypes"

/**
 * Describes the regional connectivity view to present to the user.
 */
export interface ShowConnectivityArg {
  parcellation: SxplrParcellation
  region: SxplrRegion
  template: SxplrTemplate
}

/**
 * Port implemented by whichever component wants to present the regional
 * connectivity browser to the user — e.g. `ToolbarCmp`.
 */
export abstract class ConnectivityDialogHandler {
  abstract openConnectivity(arg: ShowConnectivityArg, cb: (() => void) | null): void
}

/**
 * Root-level relay that lets unrelated components (e.g. the sibling `StatusbarCmp`)
 * reach the currently registered {@link ConnectivityDialogHandler}.
 *
 * A component wishing to handle the call registers itself via {@link register}
 * (and should {@link deregister} on destroy). Callers invoke {@link openConnectivity};
 * while no handler is registered the call is a no-op.
 *
 * Mirrors {@link DatasetDialogService}.
 */
@Injectable({ providedIn: 'root' })
export class ConnectivityDialogService {
  #handler: ConnectivityDialogHandler | null = null

  register(handler: ConnectivityDialogHandler): void {
    this.#handler = handler
  }

  deregister(handler: ConnectivityDialogHandler): void {
    if (this.#handler === handler) {
      this.#handler = null
    }
  }

  openConnectivity(arg: ShowConnectivityArg, dismissCb: (() => void) | null = null): void {
    this.#handler?.openConnectivity(arg, dismissCb)
  }
}
