import { Pipe, PipeTransform } from "@angular/core";
import { Feature } from "src/atlasComponents/sapi/sxplrTypes";
import { CustomDataSource } from "src/util/pullable";

@Pipe({
  name: 'textSearchFeature',
  pure: true,
  standalone: true,
})

export class TextSearchFeatureXform implements PipeTransform {
  public transform(ds: CustomDataSource<Feature> | Feature[], searchTerm: string|null=null) {
    if (!searchTerm) {
      return ds
    }
    if (ds instanceof CustomDataSource) {
      return []
    }
    return ds.filter(d => d.name.toLowerCase().includes(searchTerm.toLowerCase()))
  }
}