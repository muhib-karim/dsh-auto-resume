#!/usr/bin/env node
/**
 * Generate a valid DSH Format-1 Plugin Market Index (`docs/market.json`) pinned
 * to a specific git commit SHA, and copy the icon assets beside it for GitHub Pages.
 *
 * Usage:
 *   node scripts/build-market-index.mjs [--commit <40-hex-sha>] [--out docs/market.json]
 */

import { execSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8'))

function readArg(flag) {
  const idx = process.argv.indexOf(flag)
  return idx >= 0 ? process.argv[idx + 1] : undefined
}

const commit = (
  readArg('--commit')
  ?? process.env['GITHUB_SHA']
  ?? execSync('git rev-parse HEAD', { cwd: ROOT, encoding: 'utf8' }).trim()
).toLowerCase()

if (!/^[0-9a-f]{40}$/.test(commit)) {
  throw new Error(`Expected a 40-hex-digit commit SHA, got: ${commit}`)
}

const outPath = resolve(ROOT, readArg('--out') ?? 'docs/market.json')
const publishTimestamp = Math.floor(Date.now() / 1000)

const index = {
  format: 1,
  title: {
    en: 'DSH Auto Resume Market',
    zh: 'DSH 自动续跑插件源',
    ja: 'DSH 自動再開マーケット',
    ko: 'DSH 자동 재개 마켓',
    es: 'Mercado DSH Auto Resume',
    fr: 'Marché DSH Auto Resume',
    de: 'DSH Auto Resume Markt',
    ru: 'Каталог DSH Auto Resume',
  },
  description: {
    en: 'Official Git-backed DSH plugin market index for DSH Auto Resume.',
    zh: 'DSH Auto Resume 官方插件市场源（支持一键安装与版本更新）。',
    ja: 'DSH Auto Resume 公式プラグインマーケットインデックス。',
    ko: 'DSH Auto Resume 공식 플러그인 마켓 인덱스.',
    es: 'Índice oficial de mercado para instalar DSH Auto Resume en un clic.',
    fr: 'Index officiel pour installer DSH Auto Resume en un clic.',
    de: 'Offizieller DSH-Marktindex für die Ein-Klick-Installation von DSH Auto Resume.',
    ru: 'Официальный индекс маркета для установки DSH Auto Resume в один клик.',
  },
  metadata: {
    categories: {
      productivity: {
        title: {
          en: 'Productivity',
          zh: '效率工具',
          ja: '生産性',
          ko: '생산성',
          es: 'Productividad',
          fr: 'Productivité',
          de: 'Produktivität',
          ru: 'Продуктивность',
        },
      },
    },
    labels: {
      'dsh-go-native': {
        title: {
          en: 'DSH-Go Native',
          zh: 'DSH-Go 原生',
          ja: 'DSH-Go ネイティブ',
          ko: 'DSH-Go 네이티브',
          es: 'Nativo DSH-Go',
          fr: 'Natif DSH-Go',
          de: 'DSH-Go Nativ',
          ru: 'Нативно в DSH-Go',
        },
      },
      multilingual: {
        title: {
          en: '8 Languages',
          zh: '8 种语言',
          ja: '8言語対応',
          ko: '8개 언어',
          es: '8 Idiomas',
          fr: '8 Langues',
          de: '8 Sprachen',
          ru: '8 языков',
        },
      },
    },
  },
  plugins: [
    {
      name: pkg.name,
      title: {
        en: 'DSH Auto Resume',
        zh: 'DSH 自动续跑',
        ja: 'DSH 自動再開',
        ko: 'DSH 자동 재개',
        es: 'DSH Auto Resume',
        fr: 'DSH Auto Resume',
        de: 'DSH Auto Resume',
        ru: 'DSH Автопродолжение',
      },
      description: {
        en: 'Automatically resumes interrupted conversations and re-arms active /goal runs after a DSH engine restart across Desktop, Web, CLI, and DSH-Go.',
        zh: '引擎重启或崩溃恢复后，自动接续被打断的对话并重新激活运行中的 /goal 长期目标，全端通用（桌面端、Web、CLI 与 DSH-Go）。',
        ja: 'エンジン再起動後、中断された会話とアクティブな /goal 目標を自動的に再開します（Desktop / Web / CLI / DSH-Go 対応）。',
        ko: '엔진 재시작 후 중단된 대화와 활성 /goal 작업을 자동으로 이어갑니다 (Desktop / Web / CLI / DSH-Go).',
        es: 'Reanuda automáticamente conversaciones interrumpidas y metas /goal activas tras reiniciar el motor DSH en escritorio, web, CLI y DSH-Go.',
        fr: 'Reprend automatiquement les conversations interrompues et les objectifs /goal actifs après un redémarrage DSH sur Desktop, Web, CLI et DSH-Go.',
        de: 'Setzt unterbrochene Chats und aktive /goal-Ziele nach einem DSH-Neustart auf Desktop, Web, CLI und DSH-Go automatisch fort.',
        ru: 'Автоматически продолжает прерванные диалоги и активные цели /goal после перезапуска движка DSH на Desktop, Web, CLI и DSH-Go.',
      },
      icon: './icon.png',
      author: 'muhib-karim',
      homepage: 'https://muhib-karim.github.io/dsh-auto-resume/',
      repository: {
        url: 'https://github.com/muhib-karim/dsh-auto-resume.git',
      },
      metadata: {
        category: 'productivity',
        keywords: pkg.keywords,
        labels: ['dsh-go-native', 'multilingual'],
      },
      versions: [
        {
          version: pkg.version,
          publishTimestamp,
          source: {
            type: 'git',
            url: 'https://github.com/muhib-karim/dsh-auto-resume.git',
            commit,
          },
          engines: {
            dsh: pkg.engines.dsh,
          },
        },
      ],
    },
  ],
}

mkdirSync(dirname(outPath), { recursive: true })
writeFileSync(outPath, `${JSON.stringify(index, null, 2)}\n`, 'utf8')
copyFileSync(resolve(ROOT, 'icon.png'), resolve(dirname(outPath), 'icon.png'))
copyFileSync(resolve(ROOT, 'icon.svg'), resolve(dirname(outPath), 'icon.svg'))
console.log(`Wrote ${outPath} (v${pkg.version} @ ${commit.slice(0, 7)})`)
