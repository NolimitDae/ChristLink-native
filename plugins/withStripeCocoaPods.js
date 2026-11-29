// stripe-react-native 0.81 resolves the Stripe iOS SDK through Swift Package Manager, which only works when the pod
// is built as a dynamic framework. This app (like every Expo app by default) builds pods statically, so `pod install`
// stops with "Resolving the Stripe iOS SDK through Swift Package Manager requires dynamic frameworks" and every iOS
// EAS build fails in Install pods. `$StripeDisableSPM = true` makes Stripe use its CocoaPods pods instead (Stripe's
// documented fallback), so nothing else about the native build has to change.
// When Stripe drops the pods, switch to expo-build-properties `ios.useFrameworks: "dynamic"` and remove this plugin.
const { withPodfile } = require('expo/config-plugins');

const LINE = '$StripeDisableSPM = true # @christlink/stripe-cocoapods';

module.exports = function withStripeCocoaPods(config) {
  return withPodfile(config, (cfg) => {
    if (!cfg.modResults.contents.includes(LINE)) cfg.modResults.contents = `${LINE}\n${cfg.modResults.contents}`;
    return cfg;
  });
};
