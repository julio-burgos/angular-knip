#!/usr/bin/env node

/**
 * CLI entry point for angular-knip
 */

import { Command } from 'commander';
import chalk from 'chalk';
import { UsageAnalyzer } from './analyzer/usage-analyzer.js';
import { ConsoleReporter } from './reporter/console-reporter.js';
import type { AnalyzeOptions, AngularArtifactType } from './types.js';
import { resolve } from 'path';

const program = new Command();

program
  .name('angular-knip')
  .description('Detect unused Angular components, services, pipes, modules, and directives')
  .version('0.1.0')
  .argument('[path]', 'Path to Angular project', process.cwd())
  .option('-d, --detailed', 'Show detailed usage information for used artifacts')
  .option('-t, --type <type>', 'Filter by artifact type (component|service|pipe|module|directive)')
  .option('-e, --exclude <patterns...>', 'Additional exclude patterns')
  .action(async (path: string, options) => {
    try {
      const projectPath = resolve(path);

      console.log(chalk.bold.cyan('\n🔍 Angular Clean - Unused Code Detector\n'));
      console.log(chalk.gray(`Analyzing project at: ${projectPath}\n`));

      // Validate type filter if provided
      if (options.type) {
        const validTypes = ['component', 'service', 'pipe', 'module', 'directive'];
        if (!validTypes.includes(options.type)) {
          console.error(
            chalk.red(`\n❌ Invalid type: ${options.type}. Must be one of: ${validTypes.join(', ')}\n`)
          );
          process.exit(1);
        }
      }

      // Build analyze options
      const analyzeOptions: AnalyzeOptions = {
        path: projectPath,
        detailed: options.detailed || false,
        type: options.type as AngularArtifactType | undefined,
        excludePatterns: options.exclude,
      };

      // Run analysis
      const analyzer = new UsageAnalyzer(analyzeOptions);
      const report = await analyzer.analyze();

      // Display report
      const reporter = new ConsoleReporter(analyzeOptions);
      reporter.report(report);

      // Exit with appropriate code for CI/CD
      const totalFlagged = report.totalUnused + report.totalPossibleUnused;
      if (totalFlagged > 0) {
        console.log(
          chalk.yellow(
            `⚠️  Found ${report.totalUnused} unused and ${report.totalPossibleUnused} possible-unused artifact(s)\n`
          )
        );
        process.exit(1);
      } else {
        console.log(chalk.green('✓ No unused code found!\n'));
        process.exit(0);
      }
    } catch (error) {
      console.error(chalk.red('\n❌ Error during analysis:\n'));
      
      if (error instanceof Error) {
        console.error(chalk.red(error.message));
        
        if (process.env.DEBUG) {
          console.error(chalk.gray('\nStack trace:'));
          console.error(chalk.gray(error.stack));
        }
      } else {
        console.error(chalk.red(String(error)));
      }
      
      console.log(chalk.gray('\nTip: Set DEBUG=1 environment variable for more details\n'));
      process.exit(1);
    }
  });

program.parse();
