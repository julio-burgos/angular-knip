# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-03-01

### Added
- Initial release of Angular Clean
- Detection of unused Angular components, services, pipes, modules, and directives
- Smart analysis that understands Angular-specific usage patterns
- Support for both standalone and module-based components (Angular 20+)
- Console output grouped by artifact type with file paths
- Detailed mode showing where artifacts ARE used (`--detailed` flag)
- Filter by artifact type (`--type` option)
- Custom exclude patterns (`--exclude` option)
- CI/CD friendly exit codes
- Programmatic API for Node.js integration
- TypeScript parser for extracting Angular decorators and metadata
- Angular template parser for detecting selector usage
- Routes analysis for detecting routed components
- Dependency injection tracking for services
