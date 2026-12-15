import { Injectable } from "@angular/core"
import { ListDirective } from "./list/list.directive"
import { AggregatedNFeature } from "./list/nlist.directive"
import { FeatureBase } from "./base"
import { Feature } from "src/atlasComponents/sapi/sxplrTypes"

/**
 * Describes the dataset listing to present to the user.
 */
export interface ShowDatasetArg {
  /**
   * The {@link FeatureBase} providing the query context
   * (template / parcellation / region / bbox).
   */
  query: FeatureBase
  /** Total number of features, when known. */
  total?: number
  /** The features to present. */
  features: ListDirective | AggregatedNFeature<Feature>

  simple: boolean
}

/**
 * Port implemented by whichever component wants to present the list of datasets
 * (features) of a given type to the user — e.g. `ToolbarCmp`.
 */
export abstract class DatasetDialogHandler {
  abstract showDatasets(arg: ShowDatasetArg|null, cb: (() => void)|null): void
}

/**
 * Root-level relay that lets unrelated components (e.g. the sibling `StatusbarCmp`)
 * reach the currently registered {@link DatasetDialogHandler}.
 *
 * A component wishing to handle the call registers itself via {@link register}
 * (and should {@link deregister} on destroy). Callers invoke {@link showDatasets};
 * while no handler is registered the call is a no-op.
 */
@Injectable({ providedIn: 'root' })
export class DatasetDialogService {
  #handler: DatasetDialogHandler | null = null
  #dismiss: (() => void) | null = null

  register(handler: DatasetDialogHandler): void {
    this.#handler = handler
    
  }

  deregister(handler: DatasetDialogHandler): void {
    if (this.#handler === handler) {
      this.#handler = null
    }
  }

  showDatasets(arg: ShowDatasetArg|null, dismissCb: (() => void) | null = null): void {
    this.#handler?.showDatasets(arg, dismissCb)
  }
}
