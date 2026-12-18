import { CommonModule } from "@angular/common";
import { Component, inject, Input, OnChanges, SimpleChanges } from "@angular/core";
import { ReactiveFormsModule } from "@angular/forms";
import { AngularMaterialModule } from "src/sharedModules";
import { DestroyDirective } from "src/util/directives/destroy.directive";

@Component({
  selector: 'giicm-ui',
  templateUrl: './giiCm.template.html',
  styleUrls: [
    './giiCm.style.scss'
  ],
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    AngularMaterialModule,
  ],
  hostDirectives: [
    DestroyDirective,
  ]
})

export class GiiCmUI implements OnChanges {

  #ondestroy$ = inject(DestroyDirective).destroyed$

  @Input()
  urls: {
    urlL: URL
    urlR: URL
  } | undefined

  async ngOnChanges(changes: SimpleChanges) {
    const urls = changes.urls.currentValue
    const urlL = urls.urlL as URL
    const urlR = urls.urlR as URL
    const tsViewer__meta__mesh = (window as any)['tsViewer__meta__mesh']

    const meshL = tsViewer__meta__mesh.left.mesh
    const meshR = tsViewer__meta__mesh.right.mesh

    console.log(
      meshL,
      meshR,
    )
    const tsViewer = (window as any)['tsViewer']
    const cmL = await tsViewer.loadColormap(urlL)
    const cmR = await tsViewer.loadColormap(urlR)
    tsViewer.applyColorMap(meshL, cmL[0].getData())
    tsViewer.applyColorMap(meshR, cmR[0].getData())
  }

  constructor() {
    this.#ondestroy$.subscribe(() => {
      // TODO reverses
    })
  }
}
