import { useQuery } from '@tanstack/react-query'
import arenaCategoriesData from 'features/arena/data/arena-categories.json'
import arenaPortalData from 'features/arena/data/arena-portal.json'
import {
  ArenaCategoriesResponseType,
  ArenaPortalItemResponseType,
} from 'features/arena/pages/Arena'
import { sortBy } from 'lodash'

const ARENA_PORTAL_QUERY_KEY = 'arena-portal'
const ARENA_CATEGORIES_QUERY_KEY = 'arena-categories'

/**
 * TEMPORARY: the Strapi CMS is in maintenance mode, so arena content is served from static JSON
 * snapshots in `features/arena/data` (same Strapi v4 response shape). Restore the CMS `fetch`
 * (see git history) once Strapi is back.
 */
export const useArenaPortal = () => {
  return useQuery({
    queryKey: [ARENA_PORTAL_QUERY_KEY],
    queryFn: async () =>
      sortBy(arenaPortalData.data, [
        'attributes.sortOrder',
      ]) as unknown as ArenaPortalItemResponseType[],
  })
}

export const useArenaCategories = () => {
  return useQuery({
    queryKey: [ARENA_CATEGORIES_QUERY_KEY],
    queryFn: async () => arenaCategoriesData.data as unknown as ArenaCategoriesResponseType[],
  })
}
