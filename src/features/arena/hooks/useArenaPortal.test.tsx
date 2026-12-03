import React from 'react'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'

import { useArenaCategories, useArenaPortal } from './useArenaPortal'

const createWrapper = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  // eslint-disable-next-line react/display-name
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
}

describe('useArenaPortal (static JSON while Strapi is in maintenance)', () => {
  it('returns arena portal items sorted by sortOrder without calling the network', async () => {
    global.fetch = jest.fn() as jest.Mock

    const { result } = renderHook(() => useArenaPortal(), { wrapper: createWrapper() })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    const items = result.current.data
    expect(items.length).toBeGreaterThan(0)
    const orders = items.map((item) => item.attributes.sortOrder)
    expect(orders).toEqual([...orders].sort((a, b) => a - b))
    expect(items[0].attributes.image.data.attributes.url).toMatch(/^https:\/\//)
    expect(global.fetch).not.toHaveBeenCalled()
  })
})

describe('useArenaCategories (static JSON while Strapi is in maintenance)', () => {
  it('returns the arena categories without calling the network', async () => {
    global.fetch = jest.fn() as jest.Mock

    const { result } = renderHook(() => useArenaCategories(), { wrapper: createWrapper() })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(result.current.data.map((c) => c.attributes.name)).toEqual(
      expect.arrayContaining(['Games', 'Content', 'Tools'])
    )
    expect(global.fetch).not.toHaveBeenCalled()
  })
})
