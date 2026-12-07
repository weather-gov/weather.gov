# We will use Golang for data gathering tasks 

Date: 2026-07-09

### Status

Accepted

### Context
  
beta.weather.gov increasingly relies upon data that comes from many sources across the National Weather Service. These sources are not always available in the same place, or via the same predictable mechanisms (different addresses, url structures, protocols -- http vs ftp -- etc). We need a unified way to collect and process data from these disparate sources.
  
Additionally, some datasets are both large enough and updated infrequently enough that it makes more sense to grab all of the data at once, process it, and store it into our own database system. This is the case even for data that might be accessed from the API. The primary example here is how we grab Alerts: we request all alerts for the whole country in one go, process them, and then store them in the database. There are similar sources we will need to get online in the near future.
  
We need such "data harvesting" tasks to run intermittently, and to be both fast and memory efficient.
  
### Decision
  
We will use the [Go programming language](https://go.dev) for developing our data gathering and processing tasks. These tasks will take the form of compiled binaries that can be run as cron jobs in higher, cloud-hosted environments. The tasks will populate our internal database which can then be used for rapidly retrieving relevant data for beta.weather.gov
  
### Consequences
- We are adding a new language and programming environment to our system (Golang), for which there might be a learning curve for some of our engineers 
- Reduction of complexity within the existing interop: this decision will help us move alert and ghwo processing from the NodeJS-based interop application, reducing our memory and compute footprint.
- Deployment / application changes: we will need to update our cloud-gov deployment configurations to account for the new cron jobs and the corresponding binaries. We will also need to keep in mind such updated configurations when it comes to deploying to future cloud services (NWS NEC, for example)

### Primary advantages
- Reduced memory footprint of Golang vs NodeJS/Python
- Better built-in concurrency mechanisms via Go's lightweight goroutines, resulting in potentially faster processing performance at lower resource cost
- Typed system providing greater clarity into the input and output data structures for a given processing task
  
### Alternatives considered
We only considered two alternatives, the drawbacks of which we highlight below:
  
#### Python / Django for task processing
Since we already have a Python based application, we briefly considered moving this kind of processing to the Python side. The main cons were:
- Poor concurrency mechanisms compared to Go
- Larger memory footprint for our main web application
- Too much extra code/logic in our primary web application, which should be doing minimal data processing

#### Continue developing tasks in NodeJS
- Poor memory performance of NodeJS when it comes to processing tasks 
- Poor concurrency mechanisms when compared with Go
- Complexity of maintaining regular data processing and task-oriented processing in the same JS codebase, especially when it comes to adding threaded/concurrent processing mechanisms
