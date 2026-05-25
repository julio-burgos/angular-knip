/**
 * Example: Programmatic usage of Angular Clean
 */

import { analyzeAngularProject } from 'angular-knip';

async function main() {
  try {
    // Analyze an Angular project
    const report = await analyzeAngularProject({
      path: './my-angular-app',
      detailed: true,
      excludePatterns: ['**/*.stories.ts'], // Exclude Storybook files
    });

    // Access the results
    console.log(`Total artifacts analyzed: ${
      report.components.total +
      report.services.total +
      report.pipes.total +
      report.modules.total +
      report.directives.total
    }`);

    console.log(`\nUnused artifacts:`);
    console.log(`- Components: ${report.components.unused.length}`);
    console.log(`- Services: ${report.services.unused.length}`);
    console.log(`- Pipes: ${report.pipes.unused.length}`);
    console.log(`- Modules: ${report.modules.unused.length}`);
    console.log(`- Directives: ${report.directives.unused.length}`);
    console.log(`\nTotal unused: ${report.totalUnused}`);

    // List unused components
    if (report.components.unused.length > 0) {
      console.log('\nUnused Components:');
      for (const component of report.components.unused) {
        console.log(`  - ${component.className} (${component.filePath})`);
      }
    }

    // Example: Generate a JSON report
    const jsonReport = JSON.stringify(report, null, 2);
    // You could write this to a file or send to an API
    console.log('\nJSON Report available');

  } catch (error) {
    console.error('Analysis failed:', error);
    process.exit(1);
  }
}

main();
