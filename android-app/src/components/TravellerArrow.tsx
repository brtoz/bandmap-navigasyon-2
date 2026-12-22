import { Image, StyleSheet, View } from 'react-native';

const SIZE = 72;

/**
 * The traveller, as an arrow lying on the road.
 * @param rotate degrees clockwise from the top of the screen
 * @param tilt the map's pitch, so the arrow leans with the ground
 */
export function TravellerArrow({ rotate = 0, tilt = 0 }: { rotate?: number; tilt?: number }) {
  return (
    <View style={styles.box}>
      <Image
        source={require('../../assets/images/nav-arrow.png')}
        style={[styles.image, { transform: [{ perspective: 500 }, { rotateX: `${tilt * 0.8}deg` }, { rotate: `${rotate}deg` }] }]}
      />
    </View>
  );
}

/** The arrow over a map locked to the traveller: always in the middle of the uncovered area. */
export function FollowArrow({ width, height, padding, tilt }: {
  width: number;
  height: number;
  padding?: { top?: number; bottom?: number; left?: number; right?: number };
  tilt: number;
}) {
  const x = ((padding?.left ?? 0) + width - (padding?.right ?? 0)) / 2;
  const y = ((padding?.top ?? 0) + height - (padding?.bottom ?? 0)) / 2;
  return (
    <View pointerEvents="none" testID="traveller-arrow" style={{ position: 'absolute', left: x - SIZE / 2, top: y - SIZE / 2 }}>
      <TravellerArrow tilt={tilt} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: SIZE, height: SIZE },
  image: { width: SIZE, height: SIZE },
});
