import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { _electron as electron, expect, test } from '@stablyai/playwright-test'
import {
  createElectronHomeIsolation,
  assertElectronResolvedIsolatedHome
} from '../desktop/electron-fixtures/electron-home-isolation'
import { getE2ECompletedOnboardingProfile } from '../desktop/electron-fixtures/e2e-completed-onboarding-profile'
import {
  getOrcaElectronLaunchArgs,
  getElectronIsolatedKeychainArgs
} from '../desktop/electron-fixtures/electron-launch-args'
import { closeElectronAppForE2E } from '../desktop/electron-fixtures/electron-process-shutdown'
import { waitForSessionReady } from '../desktop/renderer-probes/store'

for (const sourceState of ['idle', 'working'] as const) {
  // oxlint-disable-next-line no-empty-pattern -- This journey owns its isolated hidden Electron launch.
  test(`${sourceState} Bot New chat & send preserves the source and sends text/image to separate tabs @golden`, async ({}, testInfo) => {
    // Two independent fake-provider launches plus image upload need time for hidden Electron startup.
    test.setTimeout(180_000)
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-bot-new-chat-'))
    const profile = path.join(root, 'profile')
    const bin = path.join(root, 'bin')
    fs.mkdirSync(profile)
    fs.mkdirSync(bin)
    const log = path.join(root, 'fake-provider.jsonl')
    const stub = path.join(process.cwd(), 'tests/e2e/fixtures/bot-new-chat-pi-stub.cjs')
    const wrapper = path.join(bin, process.platform === 'win32' ? 'pi.cmd' : 'pi')
    const command = `"${process.execPath}" "${stub}" "${log}" "${path.join(root, 'sessions')}"`
    fs.writeFileSync(
      wrapper,
      process.platform === 'win32'
        ? `@echo off\r\n${command} %*\r\n`
        : `#!/bin/sh\nexec ${command} "$@"\n`
    )
    if (process.platform !== 'win32') {
      fs.chmodSync(wrapper, 0o755)
    }
    const seed = getE2ECompletedOnboardingProfile()
    fs.writeFileSync(
      path.join(profile, 'orca-data.json'),
      JSON.stringify({
        ...seed,
        settings: {
          ...seed.settings,
          uiLanguage: 'en',
          botsEnabled: true,
          nativeChatProviders: { pi: true },
          defaultTuiAgent: 'pi',
          agentCmdOverrides: { pi: `"${wrapper}"` }
        }
      })
    )
    const isolation = createElectronHomeIsolation({
      inheritedEnv: process.env,
      launchEnv: {
        NODE_ENV: 'development',
        ORCA_BACKGROUND_LAUNCH: '1',
        ORCA_E2E_HEADLESS: '1',
        PATH: [bin, process.env.PATH ?? ''].join(path.delimiter)
      },
      extraEnv: {},
      userDataDir: profile
    })
    const executablePath = process.env.ORCA_BOT_NEW_CHAT_EXECUTABLE
    const app = await electron.launch({
      ...(executablePath ? { executablePath } : {}),
      args: executablePath
        ? getElectronIsolatedKeychainArgs()
        : getOrcaElectronLaunchArgs(path.join(process.cwd(), 'out/main/index.js'), false),
      env: isolation.env
    })
    try {
      assertElectronResolvedIsolatedHome(
        await app.evaluate(({ app }) => app.getPath('home')),
        isolation
      )
      const page = await app.firstWindow()
      await page.waitForFunction(() => window.__store !== undefined)
      await waitForSessionReady(page)
      await page.setViewportSize({ width: 1280, height: 900 })
      const cdp = await page.context().newCDPSession(page)
      const shot = async (name: string) => {
        const { data } = await cdp.send('Page.captureScreenshot', {
          format: 'png',
          captureBeyondViewport: false
        })
        fs.writeFileSync(
          testInfo.outputPath(`bot-new-chat-${name}.png`),
          Buffer.from(data, 'base64')
        )
      }
      const events = () =>
        fs.existsSync(log)
          ? fs
              .readFileSync(log, 'utf8')
              .trim()
              .split('\n')
              .filter(Boolean)
              .map((line) => JSON.parse(line))
          : []
      const made = await page.evaluate(async () => {
        const response = await window.api.runtime.call({
          method: 'bots.create',
          params: { name: 'Seeded New Chat Bot', agent: 'pi', takingOver: true }
        })
        if (!response.ok) {
          throw new Error(JSON.stringify(response))
        }
        if (
          !response.result ||
          typeof response.result !== 'object' ||
          !('bot' in response.result)
        ) {
          throw new Error('Missing seeded Bot')
        }
        const bot = response.result.bot
        if (!bot || typeof bot !== 'object' || !('id' in bot) || typeof bot.id !== 'string') {
          throw new Error('Missing seeded Bot id')
        }
        return { bot: { id: bot.id } }
      })
      const sourceId = await page.evaluate(async (botId) => {
        const response = await window.api.runtime.call({
          method: 'bots.chat.open',
          params: { botId }
        })
        if (!response.ok) {
          throw new Error(JSON.stringify(response))
        }
        if (
          !response.result ||
          typeof response.result !== 'object' ||
          !('sessionId' in response.result) ||
          typeof response.result.sessionId !== 'string'
        ) {
          throw new Error('Missing seeded source session')
        }
        return response.result.sessionId
      }, made.bot.id)
      await page.evaluate(async () => {
        await window.__store?.getState().fetchFolderWorkspaces({ runtimeEnvironmentId: null })
      })
      await page.getByText('Seeded New Chat Bot', { exact: true }).first().click()
      const chat = page.locator('[data-native-chat-root="true"]').last()
      await expect(chat).toBeVisible({ timeout: 30_000 })
      await expect(chat.getByRole('button', { name: 'New chat & send', exact: true })).toHaveCount(
        0
      )
      if (sourceState === 'working') {
        await chat.getByRole('textbox').fill('seeded source stays running')
        await chat.getByRole('button', { name: 'Send', exact: true }).click()
        await expect(chat).toContainText('Seeded fake Bot stays running.', { timeout: 30_000 })
        await expect(
          chat.getByRole('button', { name: 'New chat & send', exact: true })
        ).toHaveCount(0)
      }
      await chat.getByRole('textbox').fill('seeded first message in a new chat')
      const send = chat.getByRole('button', { name: 'New chat & send', exact: true })
      await expect(send).toBeEnabled({ timeout: 30_000 })
      await shot(`${sourceState}-text`)
      await send.click()
      await expect(page.locator('[data-native-chat-root="true"]').last()).toContainText(
        'seeded first message in a new chat',
        { timeout: 30_000 }
      )
      await shot('new-tab-text')
      await expect
        .poll(() => events().filter((entry) => entry.event === 'prompt').length)
        .toBe(sourceState === 'working' ? 2 : 1)
      expect(events().filter((entry) => entry.event === 'abort')).toHaveLength(0)
      const sessions = await page.evaluate(() =>
        Object.values(window.__store?.getState().unifiedTabsByWorktree ?? {})
          .flat()
          .filter((tab) => tab.contentType === 'agent-session')
          .map((tab) => tab.entityId)
      )
      expect(sessions).toContain(sourceId)
      expect(new Set(sessions).size).toBeGreaterThanOrEqual(2)
      const next = page.locator('[data-native-chat-root="true"]').last()
      if (sourceState === 'idle') {
        await next.getByRole('button', { name: 'Stop the agent', exact: true }).click()
        await expect(next.getByRole('button', { name: 'Stop the agent', exact: true })).toHaveCount(
          0
        )
      }
      const image = path.join(root, 'seeded-image.png')
      fs.writeFileSync(
        image,
        Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
          'base64'
        )
      )
      await next.getByRole('textbox').fill('seeded image in another chat')
      await app.evaluate(({ dialog }, filePath) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] })
      }, image)
      await next
        .getByRole('button', { name: /attach/i })
        .first()
        .click()
      await expect(next.getByRole('button', { name: 'New chat & send', exact: true })).toBeEnabled()
      await shot(sourceState === 'idle' ? 'done-image' : 'running-image')
      await next.getByRole('button', { name: 'New chat & send', exact: true }).click()
      await expect(page.locator('[data-native-chat-root="true"]').last()).toContainText(
        'seeded image in another chat',
        { timeout: 30_000 }
      )
      await shot('new-tab-image')
      await expect
        .poll(() => events().filter((entry) => entry.event === 'prompt').length)
        .toBe(sourceState === 'working' ? 3 : 2)
      expect(events().filter((entry) => entry.event === 'abort')).toHaveLength(
        sourceState === 'working' ? 0 : 1
      )
      await page.setViewportSize({ width: 640, height: 900 })
      await page
        .locator('[data-native-chat-root="true"]')
        .last()
        .getByRole('textbox')
        .fill('seeded narrow draft')
      const narrow = page.locator('[data-native-chat-root="true"]').last()
      const narrowSend = narrow.getByRole('button', { name: 'New chat & send', exact: true })
      if (!(await narrowSend.isVisible())) {
        await narrow.getByRole('button', { name: 'More chat controls', exact: true }).click()
      }
      await expect(
        page.getByRole('button', { name: 'New chat & send', exact: true }).last()
      ).toBeVisible()
      await expect(
        page.getByRole('button', { name: 'New chat & send', exact: true }).last()
      ).toBeEnabled()
      await shot(`narrow-${sourceState}`)
      await testInfo.attach('fake-provider', {
        body: fs.readFileSync(log),
        contentType: 'application/jsonl'
      })
    } finally {
      await closeElectronAppForE2E(app, { cleanupDaemonsForUserDataDir: profile })
      fs.rmSync(root, { recursive: true, force: true })
    }
  })
}
