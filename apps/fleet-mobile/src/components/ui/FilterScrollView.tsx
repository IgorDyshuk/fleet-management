import { forwardRef } from 'react';
import { Platform, ScrollView, type ScrollViewProps } from 'react-native';
import { ScrollView as GestureScrollView } from 'react-native-gesture-handler';

/** Keep Android workspace pagers from intercepting a filter-strip swipe. */
export const FilterScrollView = forwardRef<ScrollView, ScrollViewProps>(
  function FilterScrollView(props, ref) {
    if (Platform.OS === 'android') {
      return (
        <GestureScrollView
          {...props}
          ref={ref}
          nestedScrollEnabled
          disallowInterruption
          shouldActivateOnStart
        />
      );
    }
    return <ScrollView {...props} ref={ref} />;
  },
);
