# We will use a golang tasks for gathering and processing WPC data
  
Date: 2026-07-09

### Status 
Accepted

### Context
We have developed a need to display processed forms of probabilistic weather data. The source for this data comes from the Weather Prediction Center (WPC) in the form of GRIB2 data files, [available via FTP here](https://ftp-wpc.ncep.noaa.gov/prob_precip_portal/co/). This is a large amount of complex data that will need custom processing before we can make use of it, which makes it not suited to on-demand processing on its own.
  
### Decision
We will write the fetching, processing, and storage of this WPC data as a Golang task (see ADR 0030), and set it up to run as a scheduled cron job in our higher environments.
  
### Consequences
- We will be adding a new data source to our system, from a new location (WPC), via a different protocol (FTP)
- We will need to create a new set of database tables to handle the ingestion of this data

### Advantages
- Adding this source allows us to display probabilistic weather data to our end users via beta.weather.gov
- Writing this as a Golang task will allow us to efficiently fetch, store, and process the data without interfering with any of the other performance-critical components of our application
