import type { ServerResponse } from 'node:http'
import { defineConfig } from 'vite'

export default defineConfig({
  // Prebundle the preview worker's dependency before it can trigger a page reload.
  optimizeDeps: { include: ['fflate'] },
  plugins: [{
    name: 'ros-mode',
    configureServer(server) {
      let enabled = false
      const viewers = new Set<ServerResponse>()
      const sendMode = (response: ServerResponse) => response.write(`data: ${enabled}\n\n`)

      server.middlewares.use('/__ros_mode', (request, response) => {
        if (request.method === 'GET') {
          response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
          viewers.add(response)
          response.on('close', () => viewers.delete(response))
          sendMode(response)
          return
        }

        if (request.method !== 'POST' || request.headers['x-enable-ros'] !== '1') {
          response.writeHead(403).end()
          return
        }
        if (enabled) {
          response.writeHead(409).end()
          return
        }

        enabled = true
        response.on('close', () => {
          enabled = false
          viewers.forEach(sendMode)
        })
        response.writeHead(200, { 'Content-Type': 'text/plain' }).write('ready\n')
        viewers.forEach(sendMode)
      })
    },
  }],
})
