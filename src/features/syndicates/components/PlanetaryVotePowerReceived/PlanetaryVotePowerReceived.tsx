import { VFC } from 'react'

import { HStack, VStack, Text } from '@chakra-ui/react'
import { Colors } from 'shared/util/colors'
import { formatNumber } from 'shared/util/numbers'

export const PlanetaryVotePowerReceived: VFC<{ votePower?: number }> = ({ votePower }) => {
  return (
    <HStack display="flex" alignItems="flex-start" justifyContent="start">
      <VStack alignItems="start">
        <Text fontSize={20} fontFamily="orb" w="110px" textAlign="start">
          {formatNumber(votePower, 0, 0)}
        </Text>
        <Text
          w="110px"
          fontSize={12}
          fontFamily="tlm"
          fontWeight={600}
          lineHeight={0.1}
          textAlign="start"
          color={Colors.CARIBBEAN_GREEN}
        >
          Received Vote Power
        </Text>
      </VStack>
    </HStack>
  )
}
