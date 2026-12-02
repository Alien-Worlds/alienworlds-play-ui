import { useEffect } from 'react'

import { useSyndicatesStore } from 'features/syndicates/store/syndicatesStore'
import { useNavigate } from 'react-router-dom'
import { useModalStore } from 'shared/store/modalStore'
import { collectEvent } from 'shared/util/analytics'
import { Constants } from 'shared/util/constants'
import { isValidDacId } from 'shared/util/helpers'
import { PagePath } from 'store/main/types'

/**
 * A syndicates page's visit, on mount and when its location or planet changes. Replaces Overmind's
 * `main.showGovernance*Page` actions: closes the main drawer, selects the planet in the URL (an
 * unknown one goes back to planet select, which reports its own visit), and reports the visit
 * with the selected planet. On the candidates page it also selects the candidate in the URL.
 */
export const useGovernancePageVisit = (
  location: PagePath,
  planetId?: string,
  { candidateWalletId }: { candidateWalletId?: string } = {}
) => {
  const navigate = useNavigate()

  useEffect(() => {
    useModalStore.getState().toggleMainDrawer(false)

    if (location !== PagePath.GovernanceSelect) {
      if (!isValidDacId(planetId)) {
        navigate(PagePath.GovernanceSelect)
        return
      }
      useSyndicatesStore.getState().setSelectedDacId(planetId)
      if (location === PagePath.GovernanceSignCandidateVote) {
        useSyndicatesStore.getState().setSelectedDacCandidateWalletId(candidateWalletId)
      }
    }

    collectEvent({
      name: Constants.GA_PAGE_VISIT,
      fields: { location, planet: useSyndicatesStore.getState().selectedDacId },
    })
  }, [location, planetId])
}
