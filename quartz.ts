import { readFileSync } from "node:fs"
import type { Element, Parent, Root } from "hast"
import { h } from "preact"
import type { VFile } from "vfile"
import { parse } from "yaml"
import { loadQuartzConfig, loadQuartzLayout } from "./quartz/plugins/loader/config-loader"

// ── 테마 ──────────────────────────────────────
// 블로그 전체 설정은 weeklog.yaml, 글별 지정은 글 맨 위 속성의 `theme: lofi`.

const THEMES = ["crt", "lofi"] as const
type Theme = (typeof THEMES)[number]

function toTheme(value: unknown): Theme | undefined {
  const name = String(value ?? "")
    .trim()
    .toLowerCase()
  return THEMES.find((theme) => theme === name)
}

function loadSwitch(): { theme: Theme; force: boolean } {
  const settings = parse(readFileSync("weeklog.yaml", "utf8")) ?? {}
  const theme = toTheme(settings.theme)
  if (!theme) {
    throw new Error(`weeklog.yaml 의 theme 은 crt 나 lofi 여야 합니다. 지금 값: ${settings.theme}`)
  }
  if (typeof settings.force !== "boolean") {
    throw new Error(
      `weeklog.yaml 의 force 는 true 나 false 여야 합니다. 지금 값: ${settings.force}`,
    )
  }
  return { theme, force: settings.force }
}

const site = loadSwitch()

/** 강한 스위치면 블로그 테마, 약한 스위치면 글에 적은 테마가 먼저다. */
function themeOf(value: unknown): Theme {
  return site.force ? site.theme : (toTheme(value) ?? site.theme)
}

// ── 사진 주사선 ───────────────────────────────
// 글 맨 위 속성의 `scanline: 20`(%)을 그 글의 사진에만 적용한다. crt 테마에서만 보인다.
// 적지 않으면 DEFAULT_SCANLINE, 0 이면 없음.
// 글자 쪽 주사선은 모든 글에서 같고, quartz/styles/themes/crt.scss 의 $text-scanline 에서 정한다.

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

/** 사진마다 `<span class="photo">` 로 감싼다. 테마가 테두리와 주사선을 여기에 그린다. */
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
  name: "Weeklog",
  htmlPlugins: () => [
    () => (tree: Root, file: VFile) => {
      const { theme, scanline }: Record<string, unknown> = file.data.frontmatter ?? {}
      if (String(theme ?? "").trim() !== "" && !toTheme(theme)) {
        console.warn(
          `[weeklog] ${file.data.relativePath}: theme 값 "${theme}" 을(를) 알 수 없어 블로그 테마를 씁니다. (crt 또는 lofi)`,
        )
      }
      wrapPhotos(tree, scanlineOf(scanline))
    },
  ],
  externalResources: () => ({
    additionalHead: [
      (page) => h("meta", { name: "weeklog-theme", content: themeOf(page.frontmatter?.theme) }),
    ],
  }),
})

export default config
export const layout = await loadQuartzLayout()
