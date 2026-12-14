// Signs release builds with a keystore kept outside the repo. Gradle reads its path and passwords
// from project properties (for example ORG_GRADLE_PROJECT_aislemarkStoreFile in the environment);
// without them the release build falls back to the debug key so local builds still work.
const { withAppBuildGradle } = require('expo/config-plugins');

const MARKER = '// aislemark-release-signing';

const SIGNING_CONFIG = `
        release {
            ${MARKER}
            if (project.hasProperty('aislemarkStoreFile')) {
                storeFile file(project.property('aislemarkStoreFile'))
                storePassword project.property('aislemarkStorePassword')
                keyAlias project.property('aislemarkKeyAlias')
                keyPassword project.property('aislemarkKeyPassword')
            } else {
                storeFile file('debug.keystore')
                storePassword 'android'
                keyAlias 'androiddebugkey'
                keyPassword 'android'
            }
        }`;

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (mod) => {
    let gradle = mod.modResults.contents;
    if (gradle.includes(MARKER)) return mod;
    gradle = gradle.replace(/signingConfigs \{\s*debug \{[\s\S]*?\n        \}/, (block) => `${block}${SIGNING_CONFIG}`);
    gradle = gradle.replace(
      /(buildTypes \{[\s\S]*?release \{[\s\S]*?)signingConfig signingConfigs\.debug/,
      '$1signingConfig signingConfigs.release',
    );
    if (!gradle.includes(MARKER)) throw new Error('with-release-signing: signingConfigs block not found in app/build.gradle');
    mod.modResults.contents = gradle;
    return mod;
  });
};
