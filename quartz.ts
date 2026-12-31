import type { Element, Parent, Root } from "hast"
import type { VFile } from "vfile"
import { loadQuartzConfig, loadQuartzLayout } from "./quartz/plugins/loader/config-loader"

/**
 * 글별 사진 주사선 진하기
 *
 * 글 맨 위 속성에 `scanline: 20` 처럼 적은 숫자(%)를 그 글의 사진에만 적용한다.
 * - 적지 않은 글: DEFAULT_SCANLINE
 * - 0: 사진에 주사선 없음
 *
 * 글자 쪽 주사선은 모든 글에서 같고, quartz/styles/themes/crt.scss 의 $text-scanline 에서 정한다.
 */
const DEFAULT_SCANLINE = 20
const MAX_SCANLINE = 60

function scanlineOf(value: unknown): number {
  const text = String(value ?? "")
    .replace("%", "")
    .trim()
  const number = text === "" ? NaN : Number(text)
  if (!Number.isFinite(number)) return DEFAULT_SCANLINE
  return Math.min(Math.max(number, 0), MAX_SCANLINE)
}

/** 사진마다 `<span class="photo">` 로 감싼다. 테마가 이 위에 주사선을 그린다. */
function wrapPhotos(parent: Parent, scanline: number): void {
  parent.children = parent.children.map((child) => {
    if (child.type !== "element") return child
    const element = child as Element
    if (element.tagName !== "img") {
      wrapPhotos(element, scanline)
      return element
    }
    return {
      type: "element",
      tagName: "span",
      properties: { className: ["photo"], style: `--scanline:${scanline / 100}` },
      children: [element],
    } satisfies Element
  })
}

const config = await loadQuartzConfig()

config.plugins.transformers.push({
  name: "PhotoScanline",
  htmlPlugins: () => [
    () => (tree: Root, file: VFile) => {
      wrapPhotos(tree, scanlineOf(file.data.frontmatter?.scanline))
    },
  ],
})

export default config
export const layout = await loadQuartzLayout()
