const os = require('os');
const fs = require('fs').promises;
const { exec } = require('child_process');
const { promisify } = require('util');
const { Actuator } = require('../models/Actuator');

const execAsync = promisify(exec);

class AnalyticsController {
  constructor() {
    // Bind methods to maintain context - only bind methods that exist
    this.getSystemStats = this.getSystemStats.bind(this);
    this.getSystemInfo = this.getSystemInfo.bind(this);
    this.getActuatorAnalytics = this.getActuatorAnalytics.bind(this);
    this.getChemicalAnalytics = this.getChemicalAnalytics.bind(this);
    this.getSystemEvents = this.getSystemEvents.bind(this);
    this.getEventType = this.getEventType.bind(this);
    this.formatEventDetails = this.formatEventDetails.bind(this);
    this.exportAnalyticsData = this.exportAnalyticsData.bind(this);
    this.getSystemEventsData = this.getSystemEventsData.bind(this);
    this.getActuatorDataForDateRange = this.getActuatorDataForDateRange.bind(this);
    this.getChemicalDataForDateRange = this.getChemicalDataForDateRange.bind(this);
  }

  // Get comprehensive system statistics
  async getSystemStats(req, res) {
    try {
      // Get all system metrics concurrently
      const [cpuInfo, memoryInfo, storageInfo, temperature] = await Promise.all([
        this.getCPUUsage(),
        Promise.resolve(this.getMemoryUsage()),
        this.getStorageUsage(),
        this.getTemperature()
      ]);

      const systemStats = {
        cpu: cpuInfo,
        memory: memoryInfo,
        storage: storageInfo,
        temperature: temperature,
        uptime: this.getUptimeFormatted(),
        timestamp: new Date().toISOString(),
        platform: {
          type: os.platform(),
          arch: os.arch(),
          hostname: os.hostname(),
          release: os.release()
        }
      };

      if (res) {
        res.json({
          success: true,
          data: systemStats
        });
      } else {
        return systemStats;
      }
    } catch (error) {
      console.error('Error getting system stats:', error);
      
      if (res) {
        res.status(500).json({
          success: false,
          message: 'Failed to retrieve system statistics',
          error: error.message
        });
      } else {
        throw error;
      }
    }
  }

  // Get system events data with pagination
  async getSystemEvents(req, res) {
    try {
      const {
        startDate,
        endDate,
        type,
        actuatorId,
        page = 1,
        limit = 20,
        sortBy = 'startTime',
        sortOrder = 'desc'
      } = req.query;

      const query = {};
      
      // Date range filter
      if (startDate || endDate) {
        query['activityLog.startTime'] = {};
        if (startDate) {
          query['activityLog.startTime'].$gte = new Date(startDate);
        }
        if (endDate) {
          query['activityLog.startTime'].$lte = new Date(endDate);
        }
      }

      // Actuator type filter
      if (type) {
        query.type = type;
      }

      // Actuator ID filter
      if (actuatorId) {
        query.id = actuatorId;
      }


      // Exclude sensor-pump from events
      query.type = { $ne: 'sensor-pump' };

      // Get actuators with their activity logs
      const actuators = await Actuator.find(query, {
        id: 1,
        name: 1,
        type: 1,
        activityLog: 1
      }).lean();


      // Flatten and format system events - simplified
      const events = [];
      
      actuators.forEach(actuator => {
        if (actuator.activityLog?.length > 0) {
          actuator.activityLog.forEach(log => {
            // Filter by date range if specified
            if (startDate && new Date(log.startTime) < new Date(startDate)) return;
            if (endDate && new Date(log.startTime) > new Date(endDate)) return;
            
            // Calculate proper duration
            let calculatedDuration = 0;
            
            if (log.duration && log.duration > 0) {
              calculatedDuration = log.duration;
            } else if (log.endTime && log.startTime) {
              // Calculate duration from start and end times
              const start = new Date(log.startTime);
              const end = new Date(log.endTime);
              calculatedDuration = Math.round((end - start) / 1000); // Convert to seconds
            } else if (!log.endTime && log.startTime) {
              // For activities without endTime, skip them completely as they are incomplete
              return;
            }
            
            // Skip events with 0 or negative duration as they are invalid
            if (calculatedDuration <= 0) {
              return;
            }
            
            // Simplified system event entry
            const event = {
              time: log.startTime,
              type: this.getSimpleEventType(actuator.type),
              actuatorName: actuator.name, // Include the actual actuator name
              duration: this.formatSimpleDuration(calculatedDuration),
              mode: this.getEventMode(log)
            };
            events.push(event);
          });
        }
      });

      // Sort events by time (newest first)
      events.sort((a, b) => new Date(b.time) - new Date(a.time));

      // Apply pagination
      const startIndex = (parseInt(page) - 1) * parseInt(limit);
      const endIndex = startIndex + parseInt(limit);
      const paginatedEvents = events.slice(startIndex, endIndex);


      res.json({
        success: true,
        data: paginatedEvents,
        pagination: {
          currentPage: parseInt(page),
          totalPages: Math.ceil(events.length / parseInt(limit)),
          totalItems: events.length,
          itemsPerPage: parseInt(limit),
          hasNextPage: endIndex < events.length,
          hasPrevPage: parseInt(page) > 1
        }
      });
    } catch (error) {
      console.error('Error getting system events:', error);
      res.status(500).json({
        success: false,
        message: error.message || 'Failed to get system events'
      });
    }
  }

  // Helper method to get system events data (for internal use, not API endpoint)
  async getSystemEventsData(startDate, endDate) {
    try {
      const query = {};
      
      // Date range filter
      if (startDate || endDate) {
        query['activityLog.startTime'] = {};
        if (startDate) {
          query['activityLog.startTime'].$gte = new Date(startDate);
        }
        if (endDate) {
          query['activityLog.startTime'].$lte = new Date(endDate);
        }
      }

      // Get actuators with their activity logs, excluding sensor-pump
      const actuators = await Actuator.find({
        ...query,
        type: { $ne: 'sensor-pump' }
      }, {
        id: 1,
        name: 1,
        type: 1,
        activityLog: 1
      }).lean();

      // Flatten and format system events - simplified
      const events = [];
      
      actuators.forEach(actuator => {
        if (actuator.activityLog?.length > 0) {
          actuator.activityLog.forEach(log => {
            // Filter by date range if specified
            if (startDate && new Date(log.startTime) < new Date(startDate)) return;
            if (endDate && new Date(log.startTime) > new Date(endDate)) return;
            
            // Calculate proper duration
            let calculatedDuration = 0;
            
            if (log.duration && log.duration > 0) {
              calculatedDuration = log.duration;
            } else if (log.endTime && log.startTime) {
              // Calculate duration from start and end times
              const start = new Date(log.startTime);
              const end = new Date(log.endTime);
              calculatedDuration = Math.round((end - start) / 1000); // Convert to seconds
            } else if (!log.endTime && log.startTime) {
              // For activities without endTime, skip them completely as they are incomplete
              return;
            }
            
            // Skip events with 0 or negative duration as they are invalid
            if (calculatedDuration <= 0) {
              return;
            }
            
            // Simplified system event entry
            const event = {
              time: log.startTime,
              type: this.getSimpleEventType(actuator.type),
              actuatorName: actuator.name, // Include the actual actuator name
              duration: this.formatSimpleDuration(calculatedDuration),
              mode: this.getEventMode(log)
            };
            events.push(event);
          });
        }
      });

      // Sort events by time (newest first)
      events.sort((a, b) => new Date(b.time) - new Date(a.time));

      return events;
    } catch (error) {
      console.error('Error getting system events data:', error);
      return [];
    }
  }

  // Helper method to get simple event type
  getSimpleEventType(actuatorType) {
    const typeMap = {
      'fertilizer-pump': 'fertilizer',
      'ph-pump': 'ph',
      'pump': 'irrigation',
      'chiller': 'chiller',
      'fan': 'fan',
      'sensor-pump': 'sensor'
    };
    return typeMap[actuatorType] || actuatorType;
  }

  // Helper method to format duration simply
  formatSimpleDuration(duration) {
    if (!duration || duration <= 0) return '0s';
    
    // Handle duration in different formats
    let durationInSeconds = duration;
    
    // If duration is a string, try to parse it
    if (typeof duration === 'string') {
      const parsed = parseFloat(duration);
      if (!isNaN(parsed)) {
        durationInSeconds = parsed;
      } else {
        return duration; // Return as-is if can't parse
      }
    }
    
    // Ensure we have a valid number
    if (isNaN(durationInSeconds) || durationInSeconds <= 0) return '0s';
    
    if (durationInSeconds < 60) {
      return `${Math.round(durationInSeconds)}s`;
    } else if (durationInSeconds < 3600) {
      const minutes = Math.floor(durationInSeconds / 60);
      const seconds = Math.round(durationInSeconds % 60);
      return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
    } else {
      const hours = Math.floor(durationInSeconds / 3600);
      const minutes = Math.floor((durationInSeconds % 3600) / 60);
      const seconds = Math.round(durationInSeconds % 60);
      let result = `${hours}h`;
      if (minutes > 0) result += ` ${minutes}m`;
      if (seconds > 0 && hours === 0) result += ` ${seconds}s`;
      return result;
    }
  }

  // Helper method to get event mode
  getEventMode(log) {
    if (log.triggeredBy === 'schedule') return 'schedule';
    if (log.triggeredBy === 'rule' || log.triggeredBy === 'auto-dosing') return 'auto';
    return 'manual';
  }

  // Export analytics data
  async exportAnalyticsData(req, res) {
    try {
      const { 
        startDate, 
        endDate,
        period = 'today', 
        format = 'pdf', 
        includeCharts = true, 
        includeEvents = true 
      } = req.body;

      let start, end;

      // Handle different period types
      if (period && period !== 'custom' && period !== 'dateRange') {
        // Use predefined periods
        const now = new Date();
        
        switch (period.toLowerCase()) {
          case 'today':
            start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
            end = now;
            break;
          case 'weekly':
            start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
            end = now;
            break;
          case 'monthly':
            start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
            end = now;
            break;
          case 'yearly':
            start = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);
            end = now;
            break;
          default:
            start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
            end = now;
        }
      } else {
        // Use custom date range
        start = startDate ? new Date(startDate) : new Date(new Date().getTime() - 24 * 60 * 60 * 1000);
        end = endDate ? new Date(endDate) : new Date();
      }


      // Get data using the determined period or custom range
      let actuatorData, chemicalData;
      
      if (period && period !== 'custom' && period !== 'dateRange') {
        // Use predefined period methods
        actuatorData = await this.getActuatorAnalytics(period);
        chemicalData = await this.getChemicalAnalytics(period);
      } else {
        // For custom ranges, we need to get data with the specific date range
        actuatorData = await this.getActuatorDataForDateRange(start, end);
        chemicalData = await this.getChemicalDataForDateRange(start, end);
      }
      
      // Get system events data directly (without pagination)
      const eventsData = await this.getSystemEventsData(start, end);

      const exportData = {
        period: {
          start: start.toISOString(),
          end: end.toISOString(),
          duration: Math.ceil((end - start) / (1000 * 60 * 60 * 24)) + ' days'
        },
        actuatorUsage: actuatorData,
        chemicalUsage: chemicalData,
        events: eventsData || [],
        summary: this.generateSummary(actuatorData, chemicalData, eventsData || []),
        generatedAt: new Date().toISOString()
      };

      if (format === 'csv') {
        // CSV Export
        let csvContent = 'Analytics Export Report\n\n';
        csvContent += `Period: ${exportData.period.start} to ${exportData.period.end}\n`;
        csvContent += `Duration: ${exportData.period.duration}\n\n`;
        
        // Events table
        csvContent += 'System Events\n';
        csvContent += 'Time,Type,Duration,Mode\n';
        exportData.events.forEach(event => {
          csvContent += `"${new Date(event.time).toLocaleString()}","${event.type}","${event.duration}","${event.mode}"\n`;
        });

        csvContent += '\n\nSummary\n\n';
        csvContent += `Total Events Recorded: ${exportData.summary.totalEvents}\n\n`;
        csvContent += 'Actuators Duration:\n';
        csvContent += `${exportData.summary.actuatorTypesText}\n\n`;
        csvContent += 'Chemical Usage:\n';
        csvContent += `${exportData.summary.chemicalUsageText}\n`;

        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', `attachment; filename=analytics-export-${Date.now()}.csv`);
        res.send(csvContent);
      } else {
        // JSON Export (for frontend PDF generation)
        res.json({
          success: true,
          data: exportData
        });
      }
    } catch (error) {
      console.error('Error exporting analytics data:', error);
      res.status(500).json({
        success: false,
        message: error.message || 'Failed to export analytics data'
      });
    }
  }

  // Generate summary statistics
  generateSummary(actuatorData, chemicalData, events) {
    const summary = {
      totalEvents: events.length,
      actuatorTypes: {},
      chemicalUsage: {}
    };

    // Get actuator duration from actuatorData (in hours)
    const actuatorDuration = {};
    if (actuatorData && actuatorData.datasets && actuatorData.datasets[0]) {
      actuatorData.labels.forEach((label, index) => {
        const hours = actuatorData.datasets[0].data[index];
        if (hours > 0 && label.toLowerCase() !== 'sensor pump') {
          // Convert label to simpler format
          let simpleName = label.toLowerCase();
          if (simpleName.includes('irrigation')) simpleName = 'irrigation';
          else if (simpleName.includes('pump')) simpleName = 'pump';
          
          actuatorDuration[simpleName] = hours;
        }
      });
    }

    // Chemical usage summary
    const chemicalUsageSummary = {};
    if (chemicalData && chemicalData.datasets && chemicalData.datasets[0]) {
      chemicalData.labels.forEach((label, index) => {
        const amount = chemicalData.datasets[0].data[index];
        chemicalUsageSummary[label] = `${amount}ml`;
      });
    }

    // Convert to readable strings for export
    const actuatorDurationStr = Object.entries(actuatorDuration)
      .map(([type, hours]) => `- ${type}: ${hours} hours`)
      .join('\n') || 'No activity';
    
    const chemicalUsageStr = Object.entries(chemicalUsageSummary)
      .map(([chemical, amount]) => `- ${chemical}: ${amount}`)
      .join('\n') || 'No usage';

    // Return formatted summary
    return {
      totalEvents: events.length,
      actuatorTypes: actuatorDuration,
      chemicalUsage: chemicalUsageSummary,
      actuatorTypesText: actuatorDurationStr,
      chemicalUsageText: chemicalUsageStr
    };

    return summary;
  }

  // Helper to parse duration string to seconds
  parseDurationToSeconds(durationStr) {
    if (!durationStr || durationStr === '0s') return 0;
    
    let totalSeconds = 0;
    const parts = durationStr.match(/(\d+)([hms])/g) || [];
    
    parts.forEach(part => {
      const value = parseInt(part.slice(0, -1));
      const unit = part.slice(-1);
      
      switch (unit) {
        case 'h': totalSeconds += value * 3600; break;
        case 'm': totalSeconds += value * 60; break;
        case 's': totalSeconds += value; break;
      }
    });
    
    return totalSeconds;
  }

  // Helper method to determine event type
  getEventType(actuator, log) {
    if (actuator.type === 'fertilizer-pump') return 'fertilizer';
    if (actuator.type === 'ph-pump') return 'ph';
    if (actuator.type === 'pump') return 'pump';
    if (actuator.type === 'chiller') return 'chiller';
    if (actuator.type === 'fan') return 'fan';
    if (actuator.type === 'sensor-pump') return 'sensor';
    if (log.type === 'test') return 'test';
    return log.triggeredBy === 'rule' ? 'auto' : 'manual';
  }

  // Helper method to format event details
  formatEventDetails(actuator, log) {
    let details = [];
    
    if (log.amountDispensed) {
      details.push(`${log.amountDispensed.toFixed(1)}mL dispensed`);
    }
    
    if (actuator.type === 'pump' && log.duration) {
      const estimatedVolume = (log.duration * 0.1).toFixed(1);
      details.push(`~${estimatedVolume}L estimated`);
    }
    
    if (log.triggeredBy === 'rule') {
      details.push('Triggered by rule');
    }

    if (log.dispensingType === 'manual') {
      details.push('Manual operation');
    }

    if (log.mode === 'auto') {
      details.push('Scheduled operation');
    }
    
    return details.join(', ') || '-';
  }

  // Get detailed system information
  async getSystemInfo(req, res) {
    try {
      const systemInfo = {
        platform: os.platform(),
        architecture: os.arch(),
        hostname: os.hostname(),
        release: os.release(),
        type: os.type(),
        uptime: this.getUptimeFormatted(),
        loadavg: os.loadavg(),
        cpu: {
          model: os.cpus()[0].model,
          cores: os.cpus().length,
          speeds: os.cpus().map(cpu => cpu.speed)
        },
        network: os.networkInterfaces(),
        timestamp: new Date().toISOString()
      };

      res.json({
        success: true,
        data: systemInfo
      });
    } catch (error) {
      console.error('Error getting system info:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to retrieve system information',
        error: error.message
      });
    }
  }

  // Get actuator analytics data
  async getActuatorAnalytics(req, res) {
    try {
      // Handle both direct calls and API requests
      let period = 'today';
      if (req && req.query) {
        period = req.query.period || 'today';
      } else if (typeof req === 'string') {
        period = req; // Direct call with period as string
      }


      // Ensure period is a string
      const periodStr = String(period).toLowerCase();

      const now = new Date();
      let startDate;

      // Calculate date range based on period
      switch (periodStr) {
        case 'today':
          startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
          break;
        case 'daily': // Keep for backward compatibility
          startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
          break;
        case 'weekly':
          startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000); // Last 7 days
          break;
        case 'monthly':
          startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000); // Last 30 days
          break;
        case 'yearly':
          startDate = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000); // Last year
          break;
        default:
          startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      }


      // Get actuators with activity logs
      const actuators = await Actuator.find({}, {
        id: 1,
        name: 1,
        type: 1,
        activityLog: 1
      }).lean();


      // Process activity data
      const analytics = this.processActuatorData(actuators, startDate, periodStr);


      // If this is an API request (has res parameter), send response
      if (res) {
        res.json({
          success: true,
          data: analytics
        });
      } else {
        // Direct call, return data
        return analytics;
      }
    } catch (error) {
      console.error('Error getting actuator analytics:', error);
      
      if (res) {
        res.status(500).json({
          success: false,
          message: error.message
        });
      } else {
        throw error;
      }
    }
  }

  // Get chemical analytics data
  async getChemicalAnalytics(req, res) {
    try {
      // Handle both direct calls and API requests
      let period = 'today';
      if (req && req.query) {
        period = req.query.period || 'today';
      } else if (typeof req === 'string') {
        period = req; // Direct call with period as string
      }


      // Ensure period is a string
      const periodStr = String(period).toLowerCase();

      const now = new Date();
      let startDate;

      switch (periodStr) {
        case 'today':
          startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
          break;
        case 'daily': // Keep for backward compatibility
          startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
          break;
        case 'weekly':
          startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
          break;
        case 'monthly':
          startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
          break;
        case 'yearly':
          startDate = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);
          break;
        default:
          startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      }


      // Get both fertilizer pumps and pH pumps with activity logs
      const chemicalPumps = await Actuator.find({
        $or: [
          { type: 'fertilizer-pump' },
          { type: 'ph-pump' }
        ]
      }, {
        id: 1,
        name: 1,
        type: 1,
        nutrientType: 1,
        direction: 1, // For pH pumps
        activityLog: 1
      }).lean();


      // Process chemical usage data
      const analytics = this.processChemicalData(chemicalPumps, startDate, periodStr);


      // If this is an API request (has res parameter), send response
      if (res) {
        res.json({
          success: true,
          data: analytics
        });
      } else {
        // Direct call, return data
        return analytics;
      }
    } catch (error) {
      console.error('Error getting chemical analytics:', error);
      
      if (res) {
        res.status(500).json({
          success: false,
          message: error.message
        });
      } else {
        throw error;
      }
    }
  }

  // Process actuator data for analytics
  processActuatorData(actuators, startDate, period) {
    const actuatorTypes = {
      'fan': 'Fan',
      'chiller': 'Chiller', 
      'pump': 'Irrigation Pump'
      // Removed 'sensor-pump': 'Sensor Pump'
    };

    const colors = {
      'Fan': '#0096c7',
      'Chiller': '#40916c', 
      'Irrigation Pump': '#ff595e'
      // Removed 'Sensor Pump': '#ffca3a'
    };

    let labels = [];
    let datasets = [];

    // Generate labels based on period
    switch (period.toLowerCase()) {
      case 'today':
        labels = Object.values(actuatorTypes);
        break;
      case 'weekly':
        const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
        labels = days;
        break;
      case 'monthly':
        labels = [];
        const daysInMonth = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate();
        for (let i = 1; i <= Math.min(30, daysInMonth); i += 5) {
          labels.push(`Day ${i}-${Math.min(i + 4, daysInMonth)}`);
        }
        break;
      case 'yearly':
        labels = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        break;
    }

    if (period.toLowerCase() === 'today') {
      // For Today view - show total hours per actuator type
      const data = Object.keys(actuatorTypes).map(type => {
        let totalHours = 0;
        
        actuators.forEach(actuator => {
          if (actuator.type === type && actuator.activityLog?.length > 0) {
            const typeActivities = actuator.activityLog.filter(log => {
              return log.startTime && new Date(log.startTime) >= startDate;
            });
            
            typeActivities.forEach(log => {
              let durationInSeconds = 0;
              
              if (log.duration && log.duration > 0) {
                durationInSeconds = log.duration;
              } else if (log.endTime && log.startTime) {
                const start = new Date(log.startTime);
                const end = new Date(log.endTime);
                durationInSeconds = (end - start) / 1000;
              }
              
              if (durationInSeconds > 0) {
                totalHours += durationInSeconds / 3600; // Convert seconds to hours
              }
            });
          }
        });

        return Math.round(totalHours * 100) / 100;
      });

      datasets.push({
        label: 'Working Hours Today',
        data: data,
        backgroundColor: Object.values(colors),
        borderColor: Object.values(colors),
        borderWidth: 2
      });
    } else {
      // For other periods - create time-series data
      Object.keys(actuatorTypes).forEach(type => {
        const actuatorName = actuatorTypes[type];
        const data = [];

        if (period.toLowerCase() === 'weekly') {
          // Group by day of week
          for (let i = 0; i < 7; i++) {
            const dayStart = new Date(startDate);
            dayStart.setDate(startDate.getDate() + i);
            const dayEnd = new Date(dayStart);
            dayEnd.setDate(dayEnd.getDate() + 1);

            let dayTotal = 0;
            actuators.forEach(actuator => {
              if (actuator.type === type && actuator.activityLog?.length > 0) {
                const dayActivities = actuator.activityLog.filter(log => {
                  const logDate = new Date(log.startTime);
                  return logDate >= dayStart && logDate < dayEnd;
                });

                dayActivities.forEach(log => {
                  let durationInSeconds = 0;
                  
                  if (log.duration && log.duration > 0) {
                    durationInSeconds = log.duration;
                  } else if (log.endTime && log.startTime) {
                    const start = new Date(log.startTime);
                    const end = new Date(log.endTime);
                    durationInSeconds = (end - start) / 1000;
                  }
                  
                  if (durationInSeconds > 0) {
                    dayTotal += durationInSeconds / 3600;
                  }
                });
              }
            });
            data.push(Math.round(dayTotal * 100) / 100);
          }
        } else if (period.toLowerCase() === 'monthly') {
          // Group by 5-day periods
          const daysInPeriod = 5;
          for (let i = 0; i < labels.length; i++) {
            const periodStart = new Date(startDate);
            periodStart.setDate(startDate.getDate() + (i * daysInPeriod));
            const periodEnd = new Date(periodStart);
            periodEnd.setDate(periodEnd.getDate() + daysInPeriod);

            let periodTotal = 0;
            actuators.forEach(actuator => {
              if (actuator.type === type && actuator.activityLog?.length > 0) {
                const periodActivities = actuator.activityLog.filter(log => {
                  const logDate = new Date(log.startTime);
                  return logDate >= periodStart && logDate < periodEnd;
                });

                periodActivities.forEach(log => {
                  let durationInSeconds = 0;
                  
                  if (log.duration && log.duration > 0) {
                    durationInSeconds = log.duration;
                  } else if (log.endTime && log.startTime) {
                    const start = new Date(log.startTime);
                    const end = new Date(log.endTime);
                    durationInSeconds = (end - start) / 1000;
                  }
                  
                  if (durationInSeconds > 0) {
                    periodTotal += durationInSeconds / 3600;
                  }
                });
              }
            });
            data.push(Math.round(periodTotal * 100) / 100);
          }
        } else if (period.toLowerCase() === 'yearly') {
          // Group by month
          for (let i = 0; i < 12; i++) {
            const monthStart = new Date(startDate.getFullYear(), i, 1);
            const monthEnd = new Date(startDate.getFullYear(), i + 1, 1);

            let monthTotal = 0;
            actuators.forEach(actuator => {
              if (actuator.type === type && actuator.activityLog?.length > 0) {
                const monthActivities = actuator.activityLog.filter(log => {
                  const logDate = new Date(log.startTime);
                  return logDate >= monthStart && logDate < monthEnd;
                });

                monthActivities.forEach(log => {
                  let durationInSeconds = 0;
                  
                  if (log.duration && log.duration > 0) {
                    durationInSeconds = log.duration;
                  } else if (log.endTime && log.startTime) {
                    const start = new Date(log.startTime);
                    const end = new Date(log.endTime);
                    durationInSeconds = (end - start) / 1000;
                  }
                  
                  if (durationInSeconds > 0) {
                    monthTotal += durationInSeconds / 3600;
                  }
                });
              }
            });
            data.push(Math.round(monthTotal * 100) / 100);
          }
        }

        datasets.push({
          label: `${actuatorName} (hours)`,
          data: data,
          backgroundColor: colors[actuatorName],
          borderColor: colors[actuatorName],
          borderWidth: 2,
          fill: false
        });
      });
    }

    return { labels, datasets };
  }

  // Process chemical data for analytics
  processChemicalData(actuators, startDate, period) {
    const chemicalMap = {
      'Fertilizer A': 0,
      'Fertilizer B': 0, 
      'Fertilizer C': 0,
      'pH Down': 0,
      'pH Up': 0
    };
    
    const colors = ['#0096c7', '#40916c', '#ff595e', '#ffca3a', '#8338ec'];

    // Process each actuator
    actuators.forEach(actuator => {
      if ((actuator.type === 'fertilizer-pump' || actuator.type === 'ph-pump') &&
          actuator.activityLog?.length > 0) {
        
        // Filter activity logs within the date range
        const relevantLogs = actuator.activityLog.filter(log => 
          log.startTime && new Date(log.startTime) >= startDate
        );
        
        relevantLogs.forEach(log => {
          let chemicalName = null;
          
          // Map actuator to chemical name based on ID and type
          if (actuator.type === 'fertilizer-pump') {
            if (actuator.id === 'fertilizer-pump-a' || actuator.id.includes('fertilizer-a')) {
              chemicalName = 'Fertilizer A';
            } else if (actuator.id === 'fertilizer-pump-b' || actuator.id.includes('fertilizer-b')) {
              chemicalName = 'Fertilizer B';
            } else if (actuator.id === 'fertilizer-pump-c' || actuator.id.includes('fertilizer-c')) {
              chemicalName = 'Fertilizer C';
            } else if (actuator.name.toLowerCase().includes('fertilizer')) {
              // Fallback to name-based mapping
              if (actuator.name.toLowerCase().includes('a')) chemicalName = 'Fertilizer A';
              else if (actuator.name.toLowerCase().includes('b')) chemicalName = 'Fertilizer B';
              else if (actuator.name.toLowerCase().includes('c')) chemicalName = 'Fertilizer C';
            }
          } else if (actuator.type === 'ph-pump') {
            if (actuator.id === 'ph-up-pump' || actuator.id.includes('ph-up') || 
                actuator.name.toLowerCase().includes('ph up')) {
              chemicalName = 'pH Up';
            } else if (actuator.id === 'ph-down-pump' || actuator.id.includes('ph-down') || 
                       actuator.name.toLowerCase().includes('ph down')) {
              chemicalName = 'pH Down';
            }
          }
          
          // Add the amount if we have a valid chemical name and amount
          if (chemicalName && log.amountDispensed && log.amountDispensed > 0) {
            chemicalMap[chemicalName] += log.amountDispensed;
          } else if (chemicalName && log.duration && log.duration > 0) {
            // Fallback: estimate amount from duration and flow rate
            const flowRate = actuator.flowRate || 60; // Default 60 mL/min
            const estimatedAmount = (log.duration / 60) * flowRate; // duration in seconds, convert to minutes
            chemicalMap[chemicalName] += estimatedAmount;
          }
        });
      }
    });

    // Convert to chart format
    const labels = Object.keys(chemicalMap);
    const data = Object.values(chemicalMap).map(amount => Math.round(amount * 10) / 10);
    
    // Only return data if there's actual usage
    const hasData = data.some(amount => amount > 0);
    if (!hasData) {
      return null;
    }

    return {
      labels: labels,
      datasets: [{
        data: data,
        backgroundColor: colors,
        borderWidth: 2
      }]
    };
  }

  // Get actuator data for custom date range (for export)
  async getActuatorDataForDateRange(startDate, endDate) {
    try {

      // Get actuators with activity logs
      const actuators = await Actuator.find({}, {
        id: 1,
        name: 1,
        type: 1,
        activityLog: 1
      }).lean();


      // Process activity data
      const analytics = this.processActuatorData(actuators, startDate, 'custom');

      return analytics;
    } catch (error) {
      console.error('Error getting actuator data for date range:', error);
      throw error;
    }
  }

  // Get chemical data for custom date range (for export)
  async getChemicalDataForDateRange(startDate, endDate) {
    try {

      // Get both fertilizer pumps and pH pumps with activity logs
      const chemicalPumps = await Actuator.find({
        $or: [
          { type: 'fertilizer-pump' },
          { type: 'ph-pump' }
        ]
      }, {
        id: 1,
        name: 1,
        type: 1,
        nutrientType: 1,
        direction: 1, // For pH pumps
        flowRate: 1,
        activityLog: 1
      }).lean();


      // Process chemical usage data
      const analytics = this.processChemicalData(chemicalPumps, startDate, 'custom');

      return analytics;
    } catch (error) {
      console.error('Error getting chemical data for date range:', error);
      throw error;
    }
  }

  // Get CPU usage percentage
  async getCPUUsage() {
    return new Promise((resolve) => {
      const startTime = Date.now();
      const startUsage = process.cpuUsage();

      // Wait 1 second to get accurate CPU usage
      setTimeout(() => {
        const currentUsage = process.cpuUsage(startUsage);
        const totalTime = (Date.now() - startTime) * 1000; // microseconds
        const totalUsage = currentUsage.user + currentUsage.system;
        const cpuPercent = Math.round((totalUsage / totalTime) * 100);

        resolve({
          usage: Math.min(cpuPercent, 100), // Cap at 100%
          cores: os.cpus().length,
          model: os.cpus()[0].model,
          speed: os.cpus()[0].speed
        });
      }, 1000);
    });
  }

  // Get memory usage information
  getMemoryUsage() {
    const totalMemory = os.totalmem();
    const freeMemory = os.freemem();
    const usedMemory = totalMemory - freeMemory;
    const usagePercent = Math.round((usedMemory / totalMemory) * 100);

    return {
      total: Math.round(totalMemory / (1024 * 1024 * 1024) * 10) / 10, // GB
      used: Math.round(usedMemory / (1024 * 1024 * 1024) * 10) / 10, // GB
      free: Math.round(freeMemory / (1024 * 1024 * 1024) * 10) / 10, // GB
      usage: usagePercent
    };
  }

  // Get storage usage information
  async getStorageUsage() {
    try {
      const platform = os.platform();
      
      if (platform === 'win32') {
        return await this.getWindowsStorageUsage();
      } else {
        return await this.getLinuxStorageUsage();
      }
    } catch (error) {
      console.error('Error getting storage usage:', error);
      return {
        total: 0,
        used: 0,
        free: 0,
        usage: 0,
        error: error.message
      };
    }
  }

  // Windows storage usage
  async getWindowsStorageUsage() {
    try {
      const { stdout } = await execAsync('wmic logicaldisk get size,freespace,caption');
      const lines = stdout.trim().split('\n').slice(1); // Remove header
      
      let totalSize = 0;
      let totalFree = 0;
      
      for (const line of lines) {
        const parts = line.trim().split(/\s+/);
        if (parts.length >= 3 && parts[1] && parts[2]) {
          const freeSpace = parseInt(parts[1]);
          const size = parseInt(parts[2]);
          
          if (!isNaN(freeSpace) && !isNaN(size)) {
            totalSize += size;
            totalFree += freeSpace;
          }
        }
      }
      
      const totalUsed = totalSize - totalFree;
      const usagePercent = totalSize > 0 ? Math.round((totalUsed / totalSize) * 100) : 0;
      
      return {
        total: Math.round(totalSize / (1024 * 1024 * 1024) * 10) / 10, // GB
        used: Math.round(totalUsed / (1024 * 1024 * 1024) * 10) / 10, // GB
        free: Math.round(totalFree / (1024 * 1024 * 1024) * 10) / 10, // GB
        usage: usagePercent
      };
    } catch (error) {
      throw new Error(`Windows storage check failed: ${error.message}`);
    }
  }

  // Linux storage usage
  async getLinuxStorageUsage() {
    try {
      const { stdout } = await execAsync("df -h --total | grep '^total'");
      const parts = stdout.trim().split(/\s+/);
      
      if (parts.length >= 5) {
        const total = this.parseStorageSize(parts[1]);
        const used = this.parseStorageSize(parts[2]);
        const free = this.parseStorageSize(parts[3]);
        const usagePercent = parseInt(parts[4].replace('%', ''));
        
        return {
          total: total,
          used: used,
          free: free,
          usage: usagePercent
        };
      }
      
      throw new Error('Unable to parse df output');
    } catch (error) {
      throw new Error(`Linux storage check failed: ${error.message}`);
    }
  }

  // Parse storage size from df command (e.g., "100G" -> 100)
  parseStorageSize(sizeStr) {
    const size = parseFloat(sizeStr);
    const unit = sizeStr.slice(-1).toLowerCase();
    
    switch (unit) {
      case 'k': return Math.round(size / 1024 / 1024 * 10) / 10; // KB to GB
      case 'm': return Math.round(size / 1024 * 10) / 10; // MB to GB
      case 'g': return Math.round(size * 10) / 10; // GB
      case 't': return Math.round(size * 1024 * 10) / 10; // TB to GB
      default: return Math.round(size / 1024 / 1024 / 1024 * 10) / 10; // Bytes to GB
    }
  }

  // Get CPU temperature
  async getTemperature() {
    try {
      const platform = os.platform();
      
      if (platform === 'win32') {
        return await this.getWindowsTemperature();
      } else {
        return await this.getLinuxTemperature();
      }
    } catch (error) {
      console.error('Error getting temperature:', error);
      return {
        cpu: null,
        error: error.message
      };
    }
  }

  // Windows temperature (requires admin privileges for WMI)
  async getWindowsTemperature() {
    try {
      // Try to get temperature from WMI (requires admin privileges)
      const { stdout } = await execAsync('wmic /namespace:\\\\root\\wmi PATH MSAcpi_ThermalZoneTemperature get CurrentTemperature');
      const lines = stdout.trim().split('\n').slice(1);
      
      if (lines.length > 0 && lines[0].trim()) {
        const tempKelvin = parseInt(lines[0].trim());
        if (!isNaN(tempKelvin)) {
          const tempCelsius = Math.round((tempKelvin / 10 - 273.15) * 10) / 10;
          return {
            cpu: tempCelsius,
            unit: '°C',
            source: 'WMI'
          };
        }
      }
      
      // Fallback to simulated temperature if WMI fails
      return {
        cpu: 0, // 45-65°C
        unit: '°C',
        source: 'simulated',
        note: 'Actual temperature requires admin privileges'
      };
    } catch (error) {
      // Return simulated temperature for Windows without admin access
      return {
        cpu: 0, // 45-65°C
        unit: '°C',
        source: 'simulated',
        error: 'Temperature monitoring requires administrator privileges on Windows'
      };
    }
  }

  // Linux temperature
  async getLinuxTemperature() {
    try {
      // Try different methods to get CPU temperature on Linux
      const methods = [
        // Method 1: thermal_zone
        async () => {
          const temp = await fs.readFile('/sys/class/thermal/thermal_zone0/temp', 'utf8');
          return parseInt(temp.trim()) / 1000; // Convert from millidegrees
        },
        // Method 2: hwmon
        async () => {
          const temp = await fs.readFile('/sys/class/hwmon/hwmon0/temp1_input', 'utf8');
          return parseInt(temp.trim()) / 1000; // Convert from millidegrees
        },
        // Method 3: sensors command
        async () => {
          const { stdout } = await execAsync("sensors | grep 'Package id 0:' | awk '{print $4}' | sed 's/+//g' | sed 's/°C//g'");
          const temp = parseFloat(stdout.trim());
          if (!isNaN(temp)) return temp;
          throw new Error('sensors command failed');
        }
      ];

      // Try each method until one succeeds
      for (const method of methods) {
        try {
          const temp = await method();
          if (!isNaN(temp) && temp > 0 && temp < 150) { // Reasonable temperature range
            return {
              cpu: Math.round(temp * 10) / 10,
              unit: '°C',
              source: 'thermal_zone'
            };
          }
        } catch (methodError) {
          continue; // Try next method
        }
      }
      
      throw new Error('All temperature detection methods failed');
    } catch (error) {
      // Return simulated temperature for Linux if all methods fail
      return {
        cpu: 0, // 40-65°C
        unit: '°C',
        source: 'simulated',
        error: 'Temperature sensors not accessible'
      };
    }
  }

  // Get system uptime in a readable format
  getUptimeFormatted() {
    const uptime = os.uptime();
    const days = Math.floor(uptime / 86400);
    const hours = Math.floor((uptime % 86400) / 3600);
    const minutes = Math.floor((uptime % 3600) / 60);
    
    return {
      total_seconds: uptime,
      days: days,
      hours: hours,
      minutes: minutes,
      formatted: `${days}d ${hours}h ${minutes}m`
    };
  }
}

module.exports = new AnalyticsController();