import { fireEvent, screen } from '@testing-library/react'
import { useSyndicatesStore } from 'features/syndicates/store/syndicatesStore'
import { buildCustodian, buildDaoDetails } from 'features/syndicates/testUtils/fixtures'
import { graphqlHooks, mockGraphql } from 'features/syndicates/testUtils/graphqlMock'
import { currentPath, mockStore, renderSyndicates } from 'features/syndicates/testUtils/mockStore'
import { collectEvent } from 'shared/util/analytics'

import { PlanetDetails } from './PlanetDetails'

jest.mock('shared/util/analytics', () => ({ collectEvent: jest.fn() }))
jest.mock(
  'shared/util/config',
  () => jest.requireActual('features/syndicates/testUtils/mocks').configMock
)
jest.mock('store', () => jest.requireActual('features/syndicates/testUtils/mockStore').storeMock)
jest.mock(
  'graphql/hooks/useDaoDetails',
  () => jest.requireActual('features/syndicates/testUtils/graphqlMock').modules.useDaoDetails
)
jest.mock(
  'graphql/hooks/useDaoGlobals',
  () => jest.requireActual('features/syndicates/testUtils/graphqlMock').modules.useDaoGlobals
)
jest.mock(
  'graphql/hooks/useMsigsProposals',
  () => jest.requireActual('features/syndicates/testUtils/graphqlMock').modules.useMsigsProposals
)
jest.mock(
  '@alien-worlds/uikit',
  () => jest.requireActual('features/syndicates/testUtils/mocks').uikitMock
)
jest.mock(
  'features/glossary/components/GlossaryInfoIcon/GlossaryInfoIcon',
  () => jest.requireActual('features/syndicates/testUtils/mocks').glossaryIconMock
)
jest.mock(
  'features/syndicates/components/ProposalsTableVirtualised/ProposalsTableVirtualised',
  () => ({
    ProposalsTableVirtualised: () => <div>Proposals table</div>,
  })
)

const mockCollectEvent = collectEvent as jest.Mock

const setup = (selectedDacId = 'kavian', at = '/syndicates/kavian') => {
  const wax = { setIsSyndicatesSidebarOpen: jest.fn() }
  mockStore({ state: { wax: { selectedDacId } }, actions: { wax } })
  renderSyndicates(<PlanetDetails />, { at, path: '/syndicates/:planetId' })
  return { ...wax }
}

beforeEach(() => {
  mockGraphql({
    daoDetails: buildDaoDetails({
      custodians: {
        custodians: [
          buildCustodian({ cust_name: 'cust1.wam' }),
          buildCustodian({ cust_name: 'cust2.wam' }),
        ],
      },
    }),
  })
})

describe('PlanetDetails', () => {
  it('reports the visit for the planet in the URL, leaving the sidebar alone', () => {
    const { setIsSyndicatesSidebarOpen } = setup()

    expect(mockCollectEvent).toHaveBeenCalledWith({
      name: 'page_visit',
      fields: { location: '/syndicates/:planetId', planet: 'kavian' },
    })
    // Before: it opened the sidebar, which then opened over the page on mobile too once the
    // sidebar stopped forcing its state. The sidebar now opens itself on desktop.
    expect(setIsSyndicatesSidebarOpen).not.toHaveBeenCalled()
  })

  it('selects the planet in the URL and loads it', () => {
    setup('magor', '/syndicates/kavian')

    expect(useSyndicatesStore.getState().selectedDacId).toBe('kavian')
    expect(graphqlHooks.useDaoDetails).toHaveBeenLastCalledWith('kavian')
    expect(graphqlHooks.useDaoGlobals).toHaveBeenLastCalledWith('kavian')
    expect(graphqlHooks.useMsigsProposals).toHaveBeenLastCalledWith('kavian')
  })

  it("lists the custodians and opens a custodian's vote page", () => {
    setup()

    expect(screen.getByText('cust2.wam')).toBeInTheDocument()
    expect(screen.getByText('Proposals table')).toBeInTheDocument()

    fireEvent.click(screen.getByText('cust1.wam'))

    expect(currentPath()).toBe('/syndicates/kavian/signcandidatevote/cust1.wam')
  })

  it('waits for the DAO before listing custodians', () => {
    mockGraphql({ loading: true })
    setup()

    expect(screen.getByText('Loading Custodians, please wait..')).toBeInTheDocument()
    expect(screen.queryByText('Proposals table')).not.toBeInTheDocument()
  })
})
