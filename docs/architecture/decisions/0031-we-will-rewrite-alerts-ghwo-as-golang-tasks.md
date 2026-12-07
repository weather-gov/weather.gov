# We will rewrite our alerts and ghwo processing as golang tasks 
  
  Date: 2026-07-09
  
  ### Status
  Accepted
  
  ### Context
  With [0030](0030-we-will-use-golang-for-data-fathering-tasks.md), we established that we would switch to writing our data gathering tasks in the Go programming language. The first tasks we will write in this system will be the Alerts and GHWO gathering tasks, which are already implemented in NodeJS.
    
### Decision
We will rewrite the Alerts and GHWO gathering tasks in Go, and remove the existing code from the interop. We will continue to request these data from their existing data sources:
- For the Alerts, we will continue to use the API
- For GHWO data, we will continue to use the structure of JSON files that are available via the existing weather.gov 
  
### Consequences
- We will need to write and deploy a cron-based container to run in cloud-gov. This will allow us to run each of these binaries on a set schedule (once per hour, etc), as dictated by the needs of the given data set.
- Creation of a new section in our codebase for a language (Go) that we have not previously used on this project. There may be a learning curve.
  
### Advantages
- Reduced memory and compute footprint in the interop, because we will rely on more memory efficient Go implementation as well as the better concurrency mechanisms of Go
- Reduced complexity in the codebase due to the typed definitions of input and output data for each task 
- Greater separation of concerns: Alert and GHWO tasks will update the database quickly, then other consumers (like the Python/Django application) can simply read the processed data
- Easier debugging and testing: with these tasks isolated in a compiled/typed system, we will have an easier time writing tests and debugging data inconsistencies
  
### Alternatives considered
We only considered two alternatives:
#### Reimplement tasks in Python
This was an almost immediate no-go, due to the fact that our Python application is our primary web serving application for beta.weather.gov. We do not want to overload this piece of the system, which should primarily deal with rendering web pages to the browser.
  
#### Remaining in NodeJS for these tasks 
NodeJS has become increasingly inappropriate for these data harvesting tasks, both due to performance reasons (large memory footprint and complex, bug-prone concurrency) and code complexity.
