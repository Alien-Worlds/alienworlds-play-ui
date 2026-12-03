# Overmind → Zustand migration: arena / competitions / inventory / lore

Phase 1 (modal state, commit `ef8613f` on `feature/modal-store-zustand-migration`) ported the
self-contained `modal` Overmind namespace to `useModalStore`. This doc scopes phase 2: moving the
remaining action/store state consumed by `arena`, `competitions`, `inventory`, and `lore`.

Read this before starting work on any of the four feature branches below — it's the shared context
a fresh session won't otherwise have.

## Why this phase is not "repeat phase 1 four times"

Modal was cheap to migrate because it was fully self-contained: one small namespace, no other
namespace touched it, no side effects. None of these four features own a namespace like that.
Only `arena` has a dedicated Overmind namespace at all, and it's nearly empty. The rest of what
these features read lives inside three large, heavily shared namespaces:

| Namespace | Size | Consumer files app-wide (outside `src/store/`) |
|---|---|---|
| `src/store/wax` | 5,267 lines (2,571 in `effects.ts` — real blockchain tx logic) | 137 |
| `src/store/main` | 2,325 lines | 68 |
| `src/store/atomic` | 1,331 lines | 41 |

Those namespaces are also depended on by `mining`, `syndicates`, `profile`, `onboarding`,
`missions`, `leaderboard`, and shared components — not just the four features in scope here. So
the real question per feature isn't "how big is the store" but "is the slice this feature needs
logically isolated, or shared with another feature."

## Per-feature findings

### arena — done (`feature/arena-store-zustand-migration`)
- Owns `src/store/arena/` (`state.ts` is `Record<string, never>`, `actions.ts` is one action:
  `showArenaPortalPage`, which forwards to `main.toggleMainDrawer` + `wax.collectEvent`).
- Single call site: [src/features/arena/pages/Arena.tsx](../../src/features/arena/pages/Arena.tsx#L127).
- Effort: ~0.5 day. Just needs the two cross-namespace calls it forwards to be reachable
  (either still-Overmind at the time, or already-migrated equivalents).
- Done: the `arena` namespace is deleted; `Arena.tsx` calls `modalStore.toggleMainDrawer` and
  `collectEvent` directly. Since the analytics step (below) arena has no Overmind imports.

### competitions — done (`feature/competitions-store-zustand-migration`)
- Original finding here was wrong: `isDemoUser`/`walletId` were already read from
  `shared/store/sessionStore` (landed in Release 5.3.2, #85). The real Overmind dependency was the
  reward-claim transaction, `wax.tryClaimTournamentReward` (+ `wax.api.claimTournamentReward`
  effect), used only by competitions.
- Ported to `src/features/competitions/store/competitionsStore.ts` (`claimTournamentReward`,
  `isClaimingReward`); the Overmind action and effect are deleted. Competitions now has no imports
  from `store/` or `overmind`.
- Needed two small shared pieces, reusable by later features (see "Shared session & transactions"):
  `sessionStore.currentSession` and `shared/wax/transact`. Toasts moved to `shared/util/toast`.

### lore — done (`feature/lore-store-zustand-migration`)
- Ported into `src/features/lore/store/loreStore.ts` (the existing local-UI store, extended):
  - transactions `stakeLore`, `unstakeLore`, `claimLoreReward`, `voteLore`, `submitLore` +
    `isTransacting`, signed with `shared/wax/transact`; action payloads live in
    `utils/loreActions.ts` and are asserted field-for-field in `store/loreStore.test.ts`.
  - `loreFilter` / `setLoreFilter`.
  - the-lore GitHub reads (`lorePullRequests`, `loreReadMe`, `getLorePullRequestCommit`) in
    `utils/github.ts`, now plain `fetch` instead of `octokit` (ESM-only, breaks Jest).
- Deleted from Overmind: `wax.{tryStakeVotePowerLore, trySubmitLore, tryUnStakeLore,
  tryClaimLoreReward, tryLoreVoting, setLoreFilter, loreFilter, triggerFilterAndSortLore}`, the
  matching `wax.api` effects, `main.{getLorePullRequests, getLoreReadMe, getLorePullRequestCommit,
  lorePullRequests, loreReadMe, loreDescription}` + effects, and the GitHub `PullRequest` types.
  (The original finding missed `tryUnStakeLore` and the `loreReadMe`/`lorePullRequests` state.)
- Behaviour changes worth knowing:
  - The README/PR list used to be fetched inside `atomic.initializeOrReloadAssets` (the logged-in
    asset poll). Now the README loads when the Lore page mounts (also for logged-out/demo users),
    and PRs load when "Submit Lore" is clicked (as before).
  - Dropped `executeAfter(state.main.syncAi.tlmBalance, …)` after lore transactions: nothing reads
    `syncAi.tlmBalance`. Balances refresh through the Apollo refetches the components already do.
  - Lore transactions no longer set `wax.actionProgressState` (no lore consumer read it).
- Remaining `store/` import: `utils/utils.ts` uses `store/atomic` helpers for `filterAssets`, which
  belongs to mining (see inventory below), not lore.
- `octokit` is now unused in `src/`; it can be removed from `package.json` separately.

### inventory + mining (`atomic`) — done (`feature/mining-store-zustand-migration`)
- Inventory had no namespace of its own; its real boundary was Overmind's `atomic` state, shared
  with mining, so the two were migrated together. Mining got characterisation tests first
  (`feature/mining-testing`) so the move could be checked against them.
- `atomic` state is split by who uses it, so removing a feature doesn't touch the others:
  - **Shared** — `src/shared/store/assetsStore.ts` (`useAssetsStore`): `assets`, `bagAssets`,
    `landAsset`, `avatarAsset`, `ownedLandsAssets`, `assetsFilter` + `filteredAndSortedAssets`
    (the filter/sort is `filterAndSortAssetList`). Read by mining, inventory, syndicates and
    shared UI (`TopBar`, `LandownerView`, `PlanetInfo`, `SortBySelector*`). Imports nothing from
    `features/`.
  - **Mining only** — `src/features/mining/store/miningStore.ts` (`useMiningStore`):
    `landAssetsFilter`, `filterByToolType`, `ownedLandBoostsAssets`.
  - **Inventory only** — `src/features/inventory/store/inventoryStore.ts`:
    `ownedLandsAssetsDayBoosts`, next to the page's pagination state.
  - Neither feature imports the other's store. The one coupling left is the Overmind loader,
    which writes the two feature-only fields; it goes when the loaders move.
- Still in Overmind (`store/atomic/actions.ts`): the loaders (`initializeOrReloadAssets`, `…Bag`,
  `…MiningLand`, `…TagAndAvatar`) and the `atomic` API effects. They run on `main.updateWorld`'s
  1s tick and need `wax`/`main` state, so they move with that; meanwhile they write to the store
  through its setters. `atomic.filterAndSortAssets` is a one-line wrapper passing `wax.isLoggedIn`.
  The avatar loader's `waitUntil(state.atomic.assets)` became a store subscription
  (`assetsLoaded`), which still holds the rest of `updateWorld` until assets exist.
- The land list filter moved from lore (`filterAssets`) to `features/mining/utils/landFilter.ts`
  (`filterAndSortLands`). Overmind's own `filterLandAssets` was deleted: it filled
  `landAssetsFilter.filteredLands`, which nothing displayed.
- Behaviour kept on purpose:
  - Default land ranges still filter. They used to be skipped by identity against the `DEFAULT_*`
    constants, which never matched through Overmind's proxies; with plain objects it would have,
    so the range checks now always apply.
  - An unchanged asset poll still clears `assets` so the next poll (3s) reloads them.
- Tests: `features/mining/testUtils/mockStore` seeds `useAssetsStore` and `useMiningStore` from
  `state.atomic` / `actions.atomic` (each store gets the fields it owns), so the mining tests ran
  unchanged. Inventory tests mock `shared/store/assetsStore` like they mock `sessionStore`.
- **Mining's `wax`/`main` state and transactions** followed on the same branch, so the mining and
  inventory files are only touched (and smoke-tested) once:
  - `src/shared/store/minerStore.ts` (`useMinerStore`, shared): `miner`, `planetSelectedForMining`,
    `whereToMineIntent`, and `whereToMine` / `isOnboarded` kept as fields (recomputed on change;
    `isOnboarded` follows `sessionStore.isLoggedIn`). Read by the layouts, top bar and onboarding.
  - `useAssetsStore` adds the raw `bag` and the `setBag` / `setLand` / `setAvatar` transactions
    (builders in `shared/wax/assetActions.ts`).
  - `useMiningStore` adds land management (`managingLand*`, boost slots, `nftLandCardProperties`),
    shining (`isShining`, `shiningUrl`) and their transactions: `tryShine`, `trySetCommission`,
    `boostSlot`, `unlockSlot`, `applyMainBoost`, `setMinBoost`, `loadManagingLandDetailsAndBoosts`
    (builders in `features/mining/utils/miningActions.ts`).
  - Chain reads: `shared/wax/tables.ts` (`getTableRows`), `features/mining/utils/chainReads.ts`
    (shine info, rarity pools), `features/mining/utils/landBoosts.ts`; NFT reads in
    `shared/util/atomicassets.ts`.
  - `isOutPostModalsActive` moved to `modalStore`. The `main.show*Page` actions became
    `shared/hooks/usePageVisit` (drawer, asset-filter preset, analytics).
  - Transactions still ask Overmind's sync loop for early reloads through
    `shared/store/syncScheduler.ts`, which `store/main` registers on start-up.
- Still Overmind in mining/inventory: the onboarding flow (`onboarding`, `setOnboarding`,
  `executeOnboarding`) used by inventory's land cards. (`wax.collectEvent` moved in the analytics
  step below; mining's components and pages no longer import Overmind.) Overmind
  itself still runs the loaders (assets, bag, mining land, avatar) and login, which write `miner`,
  `bag` etc. into the stores.
- Behaviour changes in this step:
  - A rejected shine no longer leaves the Shining page locked (`isShining` stayed true).
  - `unlockSlot` / `setMinBoost` failures now show the chain error; before they failed silently
    and left the error to appear on the next transaction.
  - Dead state removed: `wax.selectedPlanetName`, `wax.planetLandsAssets` / `main.bindLandsMap`.

### analytics (`wax.collectEvent`) — done (`feature/analytics-zustand-migration`)
- `wax.collectEvent` was called from 15 component/hook files across almost every feature and ~35
  places inside Overmind (`main`, `missions`, `web3`, `wax`). It is now a plain function,
  `collectEvent({ name, fields })` in `shared/util/analytics.ts`, used by both. It isn't a store:
  it has no state, and nothing waits on its result. It never throws (errors are logged), like the
  Overmind `catchError` it replaces.
- It reads its context from the stores: `walletId` and `player` from `sessionStore`, `bag` from
  `useAssetsStore`, `miner.last_mine` from `useMinerStore`, NFT points from the React Query cache.
- `wax.player` (the players-table row: tag, avatar) moved to `sessionStore.player` / `setPlayer`.
  The avatar loader (`atomic.initializeOrReloadTagAndAvatar`) still fetches it and writes it there.
  Readers: `collectEvent`, `topbar/Tag.tsx`, `syndicates/pages/ManageCandidacy.tsx`.
- `queryClient` moved from `index.tsx` to `shared/util/queryClient.ts`, and the user-points key
  to `shared/hooks/queries/wax/queryKeys.ts`, so analytics doesn't import the app entry point or
  Overmind (which kept it out of tests).
- Tests mock `shared/util/analytics` instead of `useActions().wax.collectEvent`; the mining
  `mockStore` no longer defaults it.

### profile — done (`feature/profile-store-zustand-migration`, release 5.3.7)
- The four TLM claims (`wax.tryClaimMiningRewards`, `tryClaimLandownerCommissions`,
  `tryClaimLandownerAllowance`, `tryClaimUnstake`) are plain functions in `shared/wax/claims.ts`
  (`claimMiningRewards`, …, `claimUnstake(symbol)`), signed with `shared/wax/transact`. They're
  shared because syndicates calls the same claims (`PlanetaryActions`, `SyndicatesSidebar`); those
  call sites moved too. No store: callers already track their own "claiming" state
  (`profileStore.claimingStates`, local `useState` in syndicates). Payloads are asserted
  field-for-field in `shared/wax/claims.test.ts`.
- `main.showProfileInfoPage` became `usePageVisit(PagePath.ProfileInfo)`.
- Deleted from Overmind: the four `try*` actions, their `wax.api` effects
  (`claimUnstake`, `claimMiningRewards`, `claimLandownerAllowance`, `claimLandownerComissions`) and
  `main.showProfileInfoPage`.
- Behaviour changes:
  - Dropped `executeAfter(syncAi.tlmBalance | rewardsClaims | planets, …)` after the claims: no
    loader checks those slots with `shouldExecute`, so they never triggered anything.
  - With no wallet, a claim now resolves `false` without sending. Before, the effect returned
    early and the action reported success.
- Left on purpose: `PlanetaryTokens` still reads `wax.selectedDacId`. It's the syndicates planet
  selection (~250 references across syndicates and `main`), so it moves with syndicates.

### leaderboard + compact sidebar — done (`feature/leaderboard-store-zustand-migration`, release 5.3.7)
- `Leaderboard.tsx` reads players through `shared/wax/players.ts` (`getPlayer`, on the shared
  `getTableRows`) and avatars through `shared/util/atomicassets` `getAssetById`. Overmind's
  `wax.api.getPlayer` / `atomic.api.getAssetById` effects stay: its own loaders still use them.
- `main.isCompactSidebar` / `toggleCompactSidebar` moved to `useModalStore`, next to
  `isMainDrawerOpen` / `toggleMainDrawer`, with every reader (sidebar, layouts, top bar,
  `shared/util/hooks`).
- Deleted `useLeaderboardData`, `useLeaderboardState` and `LeaderboardService`: unused since the
  initial commit (the page has its own copy of that logic).
- Leaderboard had no tests; `pages/Leaderboard.test.tsx` and `utils/leaderboardQueries.test.tsx`
  now cover the list/search/paging flow and the API requests.
- Behaviour changes:
  - Logged-out and demo users now see avatars and tags: Overmind's `getPlayer` needed a wallet.
  - Fixed (#110): one failed player/avatar lookup no longer leaves the table on "Loading...";
    that row just has no tag/avatar. Lookups for results that changed meanwhile (paging again)
    are dropped, so an earlier page can't replace the current one.

### outpost — done (`feature/outpost-store-zustand-migration`, release 5.3.8)
- The three redemptions are plain functions in `features/outpost/utils/redeemOffers.ts`
  (`redeemAWNftOffer`, `redeemCommunityNftOffer`, `redeemLevelOffer`), signed with
  `shared/wax/transact`, used as the `mutationFn` of the existing React Query hooks.
- Community offers load through `features/outpost/utils/premintOffers.ts` (`loadPremintOffers`,
  for `useWaxPagination`), on two new shared readers: `shared/wax/tables` `getTablePage` (keeps
  `more` / `next_key`) and `shared/util/atomicassets` `getTemplatesByIds`.
- Deleted from Overmind: `wax.loadPremintOffersAction`, `wax.resetLastTransactionError`, and the
  `wax.api` effects `redeemAWNftOffer`, `redeemCommunityNftOffer`, `redeemLevelOffer`,
  `getPremintOffers`.
- Outpost had no tests; the redeem functions, premint loader, the three mutation hooks and
  `CommunityNftOffers` are now covered.
- Behaviour changes (bug fixes):
  - Overmind's `executeTransactWharf` swallows transaction errors, so a failed or rejected fuse
    resolved the mutation: it showed "Fuse success" and subtracted the shards. Now `onError` runs:
    "Not enough shards" / "Fuse failed" (and the level-reward failure toast) actually show.
  - The swallowed error also stayed in `wax.lastTransactionError`, so the next Overmind
    transaction elsewhere (staking, voting…) reported it as its own failure. Outpost no longer
    writes it.
  - Logged out, `loadPremintOffers` returns an empty last page; Overmind returned `null`, which
    crashed inside `useWaxPagination` and left the Community tab's spinner up.
- Its AW offers, level offers and templates come through the shared query hooks, moved in the
  next step (6b), so outpost no longer reaches Overmind at all.

### shared query hooks (6b) — done (`feature/shared-queries-zustand-migration`, release 5.3.8)
- `shared/hooks/queries` no longer calls Overmind. Each hook keeps its query key and interval and
  reads through a shared function instead of an effect:
  - `wax/useLoadAWNftOffers` → `shared/wax/userPoints` `getPointsOffers` (all pages, via
    `getTablePage`);
  - `wax/useLoadLevelNftOffers` → `getLevelOffers`;
  - `wax/useGetMemberTerms` (syndicates) → `shared/util/ipfs` `fetchIpfsText`;
  - `atomic/useGetTemplatesByIds` → `shared/util/atomicassets` `getTemplatesByIds`.
- The wax ones still return `null` without a wallet, as the effects did (read from
  `sessionStore.walletId` when the query runs).
- Deleted `wax/useLoadUserPoints`: it has no callers and never had any. Deleted from Overmind:
  `wax.api.{getUserPoints, getLevelOffers, getPointsOffers, getPlanetMemberTermsText}` and
  `atomic.api.getTemplatesByIds`.
- Found while doing this, not changed (they predate the migration):
  - Nothing ever loads the `user-points` query, so `collectEvent` always sends
    `nftPoints: undefined`, and the outpost fuse hooks' `user-points` cache updates are no-ops.
    Points shown in the UI come from GraphQL `walletDetails`.
  - After a fuse, Outpost's shards balance (`walletDetails`, `cache-first`) isn't refetched, so
    it only updates on reload.

### missions + web3 — done (`feature/missions-store-zustand-migration`, release 5.3.9)
- Characterisation tests came first (`feature/missions-testing`). Four bugs they found were fixed
  on `fix/missions-bugs` before the move: the `useWalletConnect` wallet lookup that could loop
  forever, the My Missions badge stuck at its mount count, the explorer loader stuck after a
  failed request, and the mobile drawer's hardcoded countdown.
- Overmind's `missions` and `web3` namespaces are deleted. In their place:
  - `features/missions/store/missionsStore.ts` (`useMissionsStore`): recent missions, the
    explorer, NFTs, the sorted list and filter, the selection, joining / claiming, the newsletter
    flags. `explorerMissions`, `currentMissions`, `availableMissions`, `totalMissionsRewards`,
    `missionsToClaimCount` and `selectedMission` are fields recomputed when the missions or the
    selection change. The loaders and their schedules (formerly `main.syncAi.recentMissions`,
    `explorer`, `missionNfts`, `bscBalance`) live here too.
  - `features/missions/store/bscWalletStore.ts` (`useBscWalletStore`): the web3-onboard wallet,
    `isAutoConnect` / `isSync`, the BSC TLM and staked balances (formatted on change), NFT load
    progress.
  - `shared/store/overlayMessagesStore.ts` (`useOverlayMessagesStore`): the loading / info / error
    overlays the layouts show. Shared because Overmind's onboarding flow writes the loading message.
  - Plain functions: `features/missions/utils/missionsApi.ts` (missions API and IPFS templates) and
    `utils/bscContracts.ts` (the BSC contract calls). Types and helpers moved to
    `features/missions/types/missionsTypes.ts` and `utils/missionHelpers.tsx`;
    `withMissionView` returns a copy instead of mutating the mission.
- `features/missions/components/MissionsSync` (rendered once by `MainLayout`) calls
  `useMissionsStore.sync(pathname)` every second, and straight away when the page or main drawer
  changes. It replaces the missions part of `main.updateWorld`. Views are refreshed as new objects
  each second on the missions pages.
- The `main.show*Page` missions actions became `usePageVisit` plus the store
  (`setSelectedMissionsTab`, `resortMissions`, `selectMission`). `usePageVisit` now also fires when
  its location changes, since Missions Centre and My Missions are one mounted component.
- Tests: `features/missions/testUtils/mockStore` seeds the three stores from `state.missions` /
  `state.web3` and their actions, so the component tests kept their setup. The Overmind action tests
  became `missionsStore.test.ts`; each changed behaviour has a test saying what it used to do.
- Behaviour changes:
  - The loaders run only while something shows their data: the missions pages, the main drawer and,
    for the explorer and BSC balance, Profile → Balances. Before, the explorer loader skipped
    Profile → Balances (an inverted check), so staked BSC TLM there only showed if the explorer had
    loaded elsewhere first; it polled every other page instead. The BSC balance was read every
    second on every page; it now follows its 1-minute schedule, TLM transfers and account switches.
    The demo explorer (no BSC wallet) no longer rebuilds and re-sorts every second.
  - Recent missions refresh on their 5-minute schedule in the main drawer too (before, only until
    anything had synced).
  - Template NFTs: the loaders wait for all of them, and share one request. Before, missions were
    matched against whatever had loaded so far (often nothing), so rarity, series and images could be
    missing until the next reload. Images move to the AW IPFS gateway as they load.
  - A failed recent missions request retries in 10s, as the explorer now does (it retried every
    second). A wallet with no mission NFTs is checked again after 2h; before, the NFT loader stayed
    in progress until `reloadMissions`. Loads no longer overlap before the first sync.
  - The sorted list is a copy: the recent missions aren't sorted in place or given the explorer's
    invest info any more. Sorting isn't delayed (300ms / 200ms debounces). The missions table keeps
    the rows it has loaded when the timers refresh, and goes back to 30 for a new list or filter.
  - `missionsToClaimCount` updates whenever the explorer does, not only on the missions pages.
  - Opening My Missions no longer also reports a Missions Centre page visit.
  - A claim error without a message shows "Error has occured!" rather than a TypeError's text.
- Dead code removed: the web3 connection callbacks (`onConnectionSuccess`, `onAccountChanged`,
  `onChainChanged`, `onDisconnect`, `getSelectedMission`; none was ever called), `web3.account`,
  `disconnectProvider`, `missions.account`, `missionsFilter.account`,
  `newsletterOnboardingWasShown`, `MissionsTitleBar`, `NewsletterUnsubscribe`, `BalanceTlmBsc`.
- Still Overmind in missions: `useMissionTimes` reads the 1s clock `main.runtimeInSeconds`, and
  `LoadingTransactionOverlay` offers the onboarding retry (`wax.showOnboardingRetry`,
  `executeOnboarding`). Both go with the final phase.
- Found, not changed: the BSC balance contract keeps listening for transfers on the first account
  it read; a load in flight when `reloadMissions` runs can still land after it (e.g. mid wallet
  switch); `GA_CHAIN_CHANGED` was only sent from the dead `onChainChanged`, so it is never sent.

### syndicates — done (`feature/syndicates-testing`, `fix/syndicates-bugs`, `feature/syndicates-store-zustand-migration`, release 5.4.0)
- Overmind's syndicates state, transactions and page visits are gone. In their place:
  - `features/syndicates/store/syndicatesStore.ts` (`useSyndicatesStore`): the selected DAO
    (`selectedDacId`, Naron by default) and its DAO info, the union verification status
    (`userWhitelistStatus`), the vote / vote power progress (`actionProgressState`), the voted
    candidates, the candidacy, withdrawal and proposal payloads the modals pass on, the candidate
    from the URL, the sidebar's open state and `isSigningDACTerms`. Its actions are the 19
    transactions (`tryStake` … `tryExecuteProposal`), `getDAOInfo`, `checkWhitelist` /
    `switchWhitelistToCustodian` and the setters. Transactions resolve `true` on success; a failure
    is toasted and resolves `false`; without a wallet nothing is sent.
  - `utils/syndicatesActions.ts`: builders for every transaction's actions (and the msig proposal
    wrapper), signed with `shared/wax/transact`. `utils/syndicatesApi.ts`: the DAO API and
    whitelist reads. The payloads are asserted field-for-field in
    `store/syndicatesTransactions.test.ts`, the same assertions that pinned the Overmind effects.
  - `hooks/useGovernancePageVisit.ts`: replaces the `main.showGovernance*` actions (closes the
    drawer, selects the planet in the URL, reports the visit).
  - `modalStore.selectedDrawerView` / `setSelectedDrawerView` (the top bar's tabs and the main
    drawer); the five dead modals are gone from `modalStore` and `ModalLayout`.
  - After the move syndicates reads only `wax.currentTag` (the candidate's name) and
    `wax.termsAccepted` from Overmind; both are session state for the final phase.
- Behaviour changes in the move:
  - `useGovernancePageVisit` reports `{ location, planet }`: the always-0 `stakedTokens` is gone.
    DAO Select still reports itself as the details page. An unknown planet in the URL goes to
    `/syndicates` for every page (DAO Select went to the unfilled `/dao/:planetId`).
  - `getDAOInfo` makes one request: the union's info (`selectedUnionDacInfo`) was never read.
    `PlanetaryCustodianBudget` loads it once per DAO; before it reloaded whenever the info changed.
  - After registering or withdrawing a candidacy the modal navigates (it was the Overmind action).
  - Dropped: the 10s auto-expiry of the member terms signing flag (`isSigningDACTerms` is cleared
    when the transaction ends) and of the vote progress (it is set to failed or succeeded). The
    `main.syncAi` reschedules after transactions (nothing read those slots; the components refetch
    their GraphQL queries) and their `refunds` / `selectedDacCandidatesCustodians` slots.
  - `PlanetaryVotePowerReceived` shows the candidate's `total_vote_power` (it always showed 0).
    `WithDrawCandidancyModal` shows the fallback avatar it always showed.
- The characterisation tests came first. The Overmind ones (`wax` governance actions and effects,
  `main` page visits) became `store/syndicatesStore.test.ts`, `store/syndicatesTransactions.test.ts`,
  `utils/syndicatesApi.test.ts` and `hooks/useGovernancePageVisit.test.tsx`; the component tests kept
  their setup, because `testUtils/mockStore` seeds the Zustand stores from `state.wax` /
  `actions.wax`. What follows is how it was before the move.
- Syndicates had no tests. These pin how it behaves on Overmind today, so the move can be checked
  against them:
  - `store/wax/governanceActions.test.ts`: the governance `wax` actions (what each sends, toasts,
    returns, writes to `actionProgressState`, which sync slots it reschedules, where it navigates),
    `getDAOInfo`, the union verification, and the UI setters.
  - `store/wax/governanceEffects.test.ts`: the exact actions each transaction sends, through the
    real `executeTransactWharf` to a stub session, and the DAO API / whitelist reads. The move to
    `shared/wax/transact` has to send the same payloads (the msig proposals serialise their inner
    action with a WaxJS client on the demo account).
  - `store/main/governancePages.test.ts`: the `main.showGovernance*` page actions and the 1s tick
    that expires `isSigningDACTerms` and `actionProgressState`. The tick mutates state from an
    effect callback, which `createOvermindMock` rejects, so those tests use a real
    `createOvermind`.
  - Component tests for every syndicates page, modal and component that reads or calls Overmind,
    plus `GovernanceLayout`, `BackgroundLayer`, and the top bar / main drawer
    (`shared/components/main-drawer/drawerView.test.tsx`).
- Helpers in `features/syndicates/testUtils`: a reactive stand-in for the Overmind `store` module
  (`setMockState` re-renders readers, so an action mock can play out what the real action writes),
  GraphQL hook stand-ins (`mockGraphql`, `graphqlHooks`), response fixtures, and module stand-ins
  (uikit `Button` / `FormField` / `PlaceRing`, react-select, react-markdown, the 3D carousel,
  Apollo's client, `ResizeObserver`). For the migration, seed the new stores from `mockStore` as
  missions did, so the component tests keep their setup.
- What syndicates read from Overmind, i.e. what moved:
  - `wax.selectedDacId` / `setSelectedDacId`: about 30 syndicates files, plus
    `profile/PlanetaryTokens`, `BackgroundLayer` and `GovernanceLayout`.
  - Transactions: `tryStake`, `tryUnstake`, `tryCancelUnstake`, `tryStakeVotePower`,
    `tryUnstakeVotePower`, `tryVotingCandidates`, `signPlanetMemberTerms`, `registerNewCandidate`,
    `activateNewCandidate`, `withdrawCandidate`, `updateCandidate`, `tryCreateNewProposal`,
    `tryChangeDaoConfigs`, `tryChangeElectionDuration`, `trySetDtapConfigs`, `tryClaimBudget`,
    `tryCancelProposal`, `tryApproveProposal`, `tryExecuteProposal`.
  - Reads: `getDAOInfo` (writes `selectedDacInfo`, `currentDAOInfo`), `checkWhitelist` /
    `switchWhitelistToCustodian` (write `userWhitelistStatus`).
  - UI state: `actionProgressState` + `resetActionProgressState` (and the 10s
    `main.autoExpireVoteDACCandidates` that resets it after a vote), `votedCandidatesList`,
    `dacCandidacyProposalPayload`, `generatedCandidancyProposal`, `dacCustodianProposalPayload`,
    `selectedDacCandidateWalletId`, `isSyndicatesSidebarOpen`, `selectedDrawerView` (top bar and
    main drawer), `main.signingDACTermsState` (from `isSigningDACTerms`).
  - Page visits: the `main.showGovernance*` actions become `usePageVisit`, but they also select the
    planet from the URL (`isValidDacId`) and send an unknown one back to `/syndicates`.
  - Session state left for the final phase: `wax.currentTag` (the candidate's name),
    `wax.termsAccepted` (loaded at login, checked before voting).
- Dead code, deleted in the move rather than ported:
  - Only ever reset, never filled: `selectedDacCandidates`, `selectedDacCustodians`,
    `dacCustodianProposals`. So `filterredAndSortedProposals`, the proposals filter
    (`proposalsFilter`, `setProposalsFilter`, `triggerFilterAndSortProposals`, and
    `filterAndSortProposals`, which `updateWorld` runs every second), `resetDacCustodianProposals`
    and `GovernanceLayout`'s `reset*List` calls do nothing. `SortByTh` /
    `proposalsTableHeaderRenderer` are unused (`ProposalsTableVirtualised` sorts locally).
    `PlanetaryVotePowerReceived` always shows 0, and `WithDrawCandidancyModal` never finds the
    candidate's avatar.
  - Never written: `userStakedDAOTokens` (so the page visits report `stakedTokens: 0`),
    `totalDAOsStakes`, `selectedPlanet`, `isStakesOnRelease`, `stakeReleaseTime` /
    `stakeReleaseTimeInDays`, `maxStakeTime`, `isStaking`, `loreVoterInfo`, `loreGlobals`.
  - Never read: `isUserWhiteListed`, `selectedUnionDacInfo`, `refundsInProgress` (its loader,
    `initializeOrReloadRefundsInProgress`, still polls every 2 min on `/syndicates`).
  - Unused UI: `VoterHistory` and with it `LazyAvatarRing`, `cachePlayerProfileImageURL`,
    `playersImageMap`, `getCandidateVotersHistory`, `cleanupVotersHistory`,
    `custodianVotersResponse`, `wax.api.getVotingHistory`; `VoteDecay`; `mapAvatarsToExplorers`,
    `reloadSyncAiPlanetCandidatesAndCustodians`, `tryCleanProposal` (+ `cleanCustodianProposal`),
    `main.showGovernanceCandidatesPage`; and five modals nothing opens: `ResigningCandidancyModal`,
    `NotEnoughTokensGenericModal`, `ProposalErrorModal`, `SignMemberTermsModal`,
    `UnstakeCandidancyModal`.
- Fixed on `fix/syndicates-bugs` (5.4.0), before the move. Each changed test says what it used to
  do:
  - Vote progress: `tryUnstakeVotePower` now toasts its success and clears `actionProgressState`
    (the unstaking modal has already closed, and `SignVoteModal` would close on a `Succeeded`).
    A thrown error is an error toast; it used to toast "Unstaking Vote Power successfully. …".
    After a transaction error, `tryStakeVotePower`, `tryUnstakeVotePower` and
    `tryVotingCandidates` set `Failed`; the first two used to leave it `InProgress`, which kept
    `SignVoteModal`'s buttons disabled (votes were reset by the 10s auto-expiry, staking wasn't).
  - `SyndicatesSidebar` sets its open state from the screen size only when shown and when the
    screen crosses the desktop size, so it can be closed on desktop and opened below 992px (the top
    bar's toggle). It used to force it on every change. `PlanetDetails` no longer opens it on mount
    (that would now open it over the page on mobile); the sidebar opens itself on desktop.
  - `CustodianDashboard` asks for a union's own proposals (it used to ask for
    `unionDAOFinder(union)`, i.e. `undefined`), and the DTAP slider is controlled and starts at 5%,
    so it proposes the rate it shows (it showed 5% but proposed 50% until moved).
- Bugs the tests still pin down (not fixed; each test says what happens today):
  - "Add Vote Power" in the sidebar opens its modal and sends `stake_vote_power` twice.
  - `PlanetaryCustodianBudget` reloads the DAO info (two requests) every time it changes, because
    its effect depends on the `selectedDacInfo` that `getDAOInfo` writes.
  - `CustodianDashboard`: a claimed budget is never detected (executed claims are filtered out
    before being counted).
  - `ManageCandidacy`: the message can't be edited, every change is put back to the profile's
    description.
  - `UnstakingVotePower`: for a candidate it opens `ErrorModal`, then closes itself, which clears
    the error type, so the modal has no message (Overmind's modal actions did the same).
  - `NotEnoughTokensToBecomeCandidateModal` decides against a fixed 5,000 TLM but shows the DAO's
    lockup; `PlanetaryCandidacy` throws when the wallet isn't among the loaded candidates.
  - `main.showGovernanceDaoSelect` navigates to the unfilled `/dao/:planetId` for an unknown planet
    and reports the visit as the details page. `main.showGovernanceManageCandidacyPage` and
    `showGovernanceCustodianDashboard` wait forever for the lists nothing fills.
  - Top bar / main drawer indexes don't line up: the tabs are Mining 0, Missions 1, Landowner 2,
    the icons Mining, Governance, Missions, Land, and the drawer shows Mining, Syndicates,
    Landowner, Missions. So the second tab opens the syndicates view, and the missions view (3)
    can't be reached from the tabs. (Still so after the move.)
  - `ConvertPlanetaryTokenModal` reports `availableTokens: undefined` (it indexes a number).

## Shared session & transactions

Features are migrated one at a time; nothing requires moving all of `wax` at once. Two shared
pieces (added on the competitions branch) make that possible for features that send transactions:

- **`sessionStore.currentSession`** — the Wharf session that signs transactions. Login still runs
  in Overmind (`main/actions.ts`: Anchor/Wombat/cloud-wallet login, `setCurrentSession` restore,
  `switchWallet`), which writes the session to both Overmind and `sessionStore`, the same bridge
  already used for `walletId`, `currentWallet` and `isAuthenticating`.
- **`shared/wax/transact(actions)`** — signs with the `sessionStore` session and throws on failure.
  Replaces the Overmind path (`effects.wax.api.executeTransactWharf`, which swallows errors into
  `state.wax.lastTransactionError`) for migrated features. Unmigrated wax actions keep using the
  old path unchanged.

The remaining runtime link is that `sessionStore` is filled by Overmind's login code. That goes
away in the final phase below.

## Recommended sequencing

1. `arena` and `competitions` — quick, nearly independent, do first. (done)
2. `lore` — contained but real; needs care around the blockchain-action ports and tests. (done)
3. `inventory` + mining's `atomic` state — split into a shared `useAssetsStore` plus mining and
   inventory stores. (done)
4. Mining transactions and mining `wax` state — onto `shared/wax/transact`, like lore. (done)
5. Analytics: `wax.collectEvent` → `shared/util/analytics`, `wax.player` → `sessionStore`. (done)
6. Small leftovers, one branch each. (done)
   - profile: claim transactions, `showProfileInfoPage`. (5.3.7; `selectedDacId` moves with
     syndicates)
   - leaderboard: `wax.api.getPlayer`, `atomic.api.getAssetById`, `main.isCompactSidebar` →
     `useModalStore`. (5.3.7)
   - outpost: `loadPremintOffersAction`, `resetLastTransactionError`, redeem effects. (5.3.8)
   - 6b. Shared read hooks in `shared/hooks/queries` (AW offers, level offers, member terms,
     templates; the unused user points hook deleted). (5.3.8)
7. `missions` (own namespace, with `web3`). (done, 5.3.9)
   Then `syndicates` (largest). Characterisation tests first, as for mining and missions (#119),
   then four of the bugs they found (#120), then the move. (done, 5.4.0)
8. **Final: session/auth** — once features no longer read session state from Overmind:
   - Move login / logout / `switchWallet` / session restore out of `main/actions.ts` into Zustand,
     writing `sessionStore` directly.
   - Point the wax API's `getCurrentSession` at `sessionStore`, or move the remaining transactions
     onto `shared/wax/transact`.
   - Delete `main.currentSession` and the Overmind → `sessionStore` mirroring.
   - Move with it everything that runs on `main.updateWorld`, which the steps above don't cover:
     - the mining loop (`main.mine`, `claimMine`, `mineDelay`, `miningGameState`, read by the
       top bar's mining counter);
     - the loaders (`atomic.initializeOrReloadAssets`, `…Bag`, `…MiningLand`, `…TagAndAvatar`,
       `wax.initializeOrReloadResources`);
     - the onboarding flow (`wax.onboarding`, `setOnboarding`, `executeOnboarding`; used by
       inventory, missions and onboarding);
     - the 1s clock `main.runtimeInSeconds` (read by missions' `useMissionTimes`).
   - Shared UI state still in `wax`: `resources` (`WaxResources`, `NetworkResourcesModal`),
     `setTag` / `isSettingTag` / `currentTag` (top bar `Tag`, read by syndicates' candidacy pages),
     `termsAccepted` (loaded at login, checked before voting). Move each with its main consumer.

## Branch naming

Following the existing convention (see `feature/modal-store-zustand-migration`, and the prior,
now-merged `feature/<name>-testing-tailwind-store-refactor` branches from PR #67/#69/#71):

- `feature/arena-store-zustand-migration`
- `feature/competitions-store-zustand-migration`
- `feature/lore-store-zustand-migration`
- `feature/inventory-store-zustand-migration`
- `feature/analytics-zustand-migration`
- `feature/profile-store-zustand-migration`, `feature/leaderboard-store-zustand-migration`,
  `feature/outpost-store-zustand-migration`, `feature/shared-queries-zustand-migration`
- `feature/missions-testing`, `fix/missions-bugs`, `feature/missions-store-zustand-migration`
- `feature/syndicates-testing`, `fix/syndicates-bugs`, `feature/syndicates-store-zustand-migration`

Release flow: cut `release/x.y.z` from `main` with a "Bump version" commit (`package.json` and
the sidebar footer), merge each finished branch into it (since 5.3.9, straight into the release
branch with `--no-ff` rather than one PR per feature), then one `Release/x.y.z` PR into `main`.
PRs are squash-merged and head branches aren't deleted on merge, so don't stack a PR on a
feature branch: once the branch below merges, the stacked PR still targets it and its change
never reaches the release (this happened with #109; #110 brought it in). Base follow-ups on the
release branch instead.

Note: `feature/arena-testing-tailwind-store-refactor` and `feature/profile-testing-tailwind-store-refactor`
are stale — their content already merged into `main` via PR #67 (Release 5.2.7) under different
commit hashes (squash merge). `feature/inventory-testing-tailwind-store-refactor` and
`feature/lore-testing-tailwind-store-refactor` are likewise merged (PR #69, #71) but only cover the
small local-UI Zustand stores (`inventoryStore.ts`, `loreStore.ts`), not the `wax`/`main`/`atomic`
slices this doc covers. None of the four are a useful base for this phase — cut new branches from
current `main` instead.
