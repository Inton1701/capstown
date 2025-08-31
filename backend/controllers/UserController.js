const User = require('../models/User');
const UserActivity = require('../models/UserActivity');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

// Master credentials that never change
const MASTER_PIN = '0000';
const MASTER_PATTERN = [1, 2, 3, 6, 9];

class UserController {
  // User authentication
  static async authenticateUser(req, res) {
    try {
      const { username, password, pattern, pin } = req.body;

      console.log('Authentication attempt:', { username, hasPassword: !!password, hasPattern: !!pattern, hasPin: !!pin });

      // Ensure default admin user exists and has correct permissions
      await User.createDefaultAdmin();

      let user = null;
      let authMethod = '';
      let isMasterAccess = false;

      // Find user by username if provided, otherwise use default admin
      if (username) {
        user = await User.findOne({ username, isActive: true });
        if (!user) {
          await UserActivity.logFailedActivity(null, username, 'login_failed', 'User not found', {}, req);
          return res.status(401).json({
            success: false,
            message: 'Invalid credentials'
          });
        }
      } else {
        // For backward compatibility - use default admin
        user = await User.findOne({ username: 'admin' });
        if (!user) {
          user = await User.createDefaultAdmin();
        }
      }

      // Check if this is a master access attempt first (bypasses lockout)
      let isMasterCredentials = false;
      if (pattern) {
        if (Array.isArray(pattern) && 
            pattern.length === MASTER_PATTERN.length &&
            pattern.every((val, index) => val === MASTER_PATTERN[index])) {
          isMasterCredentials = true;
          isMasterAccess = true;
          authMethod = 'master-pattern';
        }
      } else if (pin) {
        if (String(pin) === MASTER_PIN) {
          isMasterCredentials = true;
          isMasterAccess = true;
          authMethod = 'master-pin';
        }
      }

      // If master credentials, unlock account and proceed
      if (isMasterCredentials) {
        console.log('Master credentials detected, unlocking account...');
        await user.resetLoginAttempts();
      } else {
        // Check if account is locked for regular credentials
        if (user.isLocked) {
          await UserActivity.logFailedActivity(user._id, user.username, 'login_failed', 'Account locked', {}, req);
          return res.status(423).json({
            success: false,
            message: 'Account is temporarily locked due to too many failed attempts. Use master credentials (PIN: 0000 or Pattern: [1,2,3,6,9]) to unlock.'
          });
        }
      }

      // Ensure user has the latest permission structure
      const hasAllPermissions = user.permissions.hasOwnProperty('canViewUserActivities') &&
                               user.permissions.hasOwnProperty('canModifyUserCredentials') &&
                               user.permissions.hasOwnProperty('canModifyUserPermissions') &&
                               user.permissions.hasOwnProperty('canAccessSystemAnalytics') &&
                               user.permissions.hasOwnProperty('canViewHistory') &&
                               user.permissions.hasOwnProperty('canReceiveAlerts') &&
                               user.permissions.hasOwnProperty('canReceiveRuleNotifications') &&
                               user.permissions.hasOwnProperty('canReplyToSMS');
      
      if (!hasAllPermissions && (user.role === 'admin' || user.role === 'co-admin')) {
        console.log('Updating user permissions...');
        user.permissions = {
          canViewDashboard: true,
          canControlActuators: user.role === 'admin' ? true : user.permissions.canControlActuators || true,
          canModifySettings: user.role === 'admin',
          canManageUsers: true,
          canAccessAnalytics: true,
          canAccessSystemAnalytics: user.role === 'admin',
          canExportData: true,
          canViewHistory: true,
          canViewUserActivities: true,
          canModifyUserCredentials: true,
          canModifyUserPermissions: user.role === 'admin',
          canReceiveAlerts: user.role === 'admin' ? true : user.permissions.canReceiveAlerts || false,
          canReceiveRuleNotifications: user.role === 'admin' ? true : user.permissions.canReceiveRuleNotifications || false,
          canReplyToSMS: user.role === 'admin' ? true : user.permissions.canReplyToSMS || false
        };
        await user.save();
        console.log('User permissions updated');
      }

      let isValid = false;

      // Check authentication methods
      if (password) {
        isValid = await user.comparePassword(password);
        authMethod = 'password';
      } else if (pattern) {
        if (!isMasterCredentials) {
          isValid = user.comparePattern(pattern);
          authMethod = 'pattern';
        } else {
          isValid = true; // Already validated above
        }
      } else if (pin) {
        if (!isMasterCredentials) {
          isValid = user.comparePin(pin);
          authMethod = 'pin';
        } else {
          isValid = true; // Already validated above
        }
      }

      if (!isValid) {
        if (!isMasterCredentials) {
          await user.incrementLoginAttempts();
        }
        await UserActivity.logFailedActivity(user._id, user.username, 'login_failed', 'Invalid credentials', { authMethod }, req);
        return res.status(401).json({
          success: false,
          message: 'Invalid credentials'
        });
      }

      // Reset login attempts on successful login
      await user.resetLoginAttempts();

      // Generate JWT token with updated permissions
      const token = jwt.sign(
        { 
          userId: user._id, 
          username: user.username, 
          role: user.role,
          permissions: user.permissions,
          isMasterAccess 
        },
        process.env.JWT_SECRET || 'fallback-secret',
        { expiresIn: '8h' }
      );

      // Log successful login
      await UserActivity.logActivity(user._id, user.username, 'login', { 
        authMethod, 
        isMasterAccess 
      }, req);

      // Return user data without sensitive information
      const userData = user.toObject();
      delete userData.password;
      delete userData.patternLock;
      delete userData.pinCode;
      delete userData.loginAttempts;
      delete userData.lockUntil;

      res.json({
        success: true,
        message: `Authentication successful via ${authMethod}${isMasterAccess ? ' (Master Access)' : ''}`,
        token,
        user: userData,
        authMethod,
        isMasterAccess
      });
    } catch (error) {
      console.error('Authentication error:', error);
      res.status(500).json({
        success: false,
        message: 'Authentication error',
        error: error.message
      });
    }
  }

  // Add method to unlock user accounts
  static async unlockUserAccount(req, res) {
    try {
      const { userId } = req.params;

      // Only admins can unlock accounts
      if (req.user.role !== 'admin' && !req.user.isMasterAccess) {
        return res.status(403).json({
          success: false,
          message: 'Only administrators can unlock user accounts'
        });
      }

      const user = await User.findById(userId);
      if (!user) {
        return res.status(404).json({
          success: false,
          message: 'User not found'
        });
      }

      await user.resetLoginAttempts();

      // Log activity
      await UserActivity.logActivity(
        req.user.userId, 
        req.user.username, 
        'account_unlocked', 
        { unlockedUserId: userId, unlockedUsername: user.username },
        req
      );

      res.json({
        success: true,
        message: 'User account unlocked successfully'
      });
    } catch (error) {
      console.error('Error unlocking user account:', error);
      res.status(500).json({
        success: false,
        message: 'Error unlocking user account',
        error: error.message
      });
    }
  }

  // Get current user profile
  static async getCurrentUser(req, res) {
    try {
      console.log('getCurrentUser called with req.user:', req.user);
      
      if (!req.user || !req.user.userId) {
        return res.status(401).json({
          success: false,
          message: 'User not authenticated'
        });
      }

      const user = await User.findById(req.user.userId, {
        password: 0,
        patternLock: 0,
        pinCode: 0,
        loginAttempts: 0,
        lockUntil: 0
      });

      if (!user) {
        return res.status(404).json({
          success: false,
          message: 'User not found'
        });
      }

      res.json({
        success: true,
        data: user
      });
    } catch (error) {
      console.error('Error fetching current user:', error);
      res.status(500).json({
        success: false,
        message: 'Error fetching user profile',
        error: error.message
      });
    }
  }

  // Get all users (admin and co-admin only)
  static async getAllUsers(req, res) {
    try {
      let query = {};
      
      // Co-admins can only see users, not other admins/co-admins
      if (req.user.role === 'co-admin') {
        query.role = { $in: ['user', 'viewer'] };
      }
      
      const users = await User.find(query, {
        password: 0,
        patternLock: 0,
        pinCode: 0,
        loginAttempts: 0,
        lockUntil: 0
      }).populate('createdBy', 'username displayName').sort({ createdAt: -1 });

      res.json({
        success: true,
        data: users
      });
    } catch (error) {
      console.error('Error fetching users:', error);
      res.status(500).json({
        success: false,
        message: 'Error fetching users',
        error: error.message
      });
    }
  }

  // Create new user (admin only)
  static async createUser(req, res) {
    try {
      // Only admins can create users
      if (req.user.role !== 'admin') {
        return res.status(403).json({
          success: false,
          message: 'Only administrators can create new users'
        });
      }

      const {
        username,
        email,
        displayName,
        password,
        patternLock,
        pinCode,
        role,
        permissions
      } = req.body;

      // Validation
      if (!username || !email || !displayName) {
        return res.status(400).json({
          success: false,
          message: 'Username, email, and display name are required'
        });
      }

      // Check if user already exists
      const existingUser = await User.findOne({
        $or: [{ username }, { email }]
      });

      if (existingUser) {
        return res.status(400).json({
          success: false,
          message: 'User with this username or email already exists'
        });
      }

      const newUser = await User.create({
        username,
        email,
        displayName,
        password,
        patternLock: patternLock || [],
        pinCode,
        role: role || 'user',
        permissions,
        createdBy: req.user.userId
      });

      // Log activity
      await UserActivity.logActivity(
        req.user.userId, 
        req.user.username, 
        'user_created', 
        { newUserId: newUser._id, newUsername: username, newUserRole: role },
        req
      );

      // Remove sensitive data from response
      const userData = newUser.toObject();
      delete userData.password;
      delete userData.patternLock;
      delete userData.pinCode;

      res.status(201).json({
        success: true,
        message: 'User created successfully',
        data: userData
      });
    } catch (error) {
      console.error('Error creating user:', error);
      res.status(500).json({
        success: false,
        message: 'Error creating user',
        error: error.message
      });
    }
  }

  // Update user
  static async updateUser(req, res) {
    try {
      const { userId } = req.params;
      const updates = req.body;

      const user = await User.findById(userId);
      if (!user) {
        return res.status(404).json({
          success: false,
          message: 'User not found'
        });
      }

      // Role-based access control
      if (req.user.role === 'admin') {
        // Admin can update everything except their own deletion
        if (userId === req.user.userId && updates.hasOwnProperty('isActive') && !updates.isActive) {
          return res.status(400).json({
            success: false,
            message: 'Administrators cannot deactivate their own account'
          });
        }
      } else if (req.user.role === 'co-admin') {
        // Co-admin restrictions
        if (user.role === 'admin' || user.role === 'co-admin') {
          return res.status(403).json({
            success: false,
            message: 'Co-administrators cannot modify other administrators'
          });
        }
        // Co-admins cannot change roles
        if (updates.hasOwnProperty('role')) {
          delete updates.role;
        }
      } else {
        // Regular users can only update themselves (non-sensitive fields)
        if (req.user.userId !== userId) {
          return res.status(403).json({
            success: false,
            message: 'You can only update your own profile'
          });
        }
        // Remove sensitive fields for regular users
        delete updates.role;
        delete updates.permissions;
        delete updates.isActive;
      }

      // Update user
      Object.assign(user, updates);
      await user.save();

      // Log activity
      await UserActivity.logActivity(
        req.user.userId, 
        req.user.username, 
        'user_updated', 
        { updatedUserId: userId, updatedFields: Object.keys(updates) },
        req
      );

      // Remove sensitive data from response
      const userData = user.toObject();
      delete userData.password;
      delete userData.patternLock;
      delete userData.pinCode;
      delete userData.loginAttempts;
      delete userData.lockUntil;

      res.json({
        success: true,
        message: 'User updated successfully',
        data: userData
      });
    } catch (error) {
      console.error('Error updating user:', error);
      res.status(500).json({
        success: false,
        message: 'Error updating user',
        error: error.message
      });
    }
  }

  // Delete user (admin only, cannot delete themselves)
  static async deleteUser(req, res) {
    try {
      const { userId } = req.params;

      // Only admins can delete users
      if (req.user.role !== 'admin') {
        return res.status(403).json({
          success: false,
          message: 'Only administrators can delete users'
        });
      }

      // Prevent deleting self
      if (req.user.userId === userId) {
        return res.status(400).json({
          success: false,
          message: 'Administrators cannot delete their own account'
        });
      }

      const user = await User.findById(userId);
      if (!user) {
        return res.status(404).json({
          success: false,
          message: 'User not found'
        });
      }

      // Prevent deleting other admins
      if (user.role === 'admin') {
        return res.status(400).json({
          success: false,
          message: 'Cannot delete administrator accounts'
        });
      }

      await User.findByIdAndDelete(userId);

      // Log activity
      await UserActivity.logActivity(
        req.user.userId, 
        req.user.username, 
        'user_deleted', 
        { deletedUserId: userId, deletedUsername: user.username, deletedUserRole: user.role },
        req
      );

      res.json({
        success: true,
        message: 'User deleted successfully'
      });
    } catch (error) {
      console.error('Error deleting user:', error);
      res.status(500).json({
        success: false,
        message: 'Error deleting user',
        error: error.message
      });
    }
  }

  // Change user credentials
  static async changeCredentials(req, res) {
    try {
      const { userId } = req.params;
      const { credentialType, newPin, newPassword, newPattern, pin, password } = req.body;

      const user = await User.findById(userId);
      if (!user) {
        return res.status(404).json({
          success: false,
          message: 'User not found'
        });
      }

      // Role-based access control
      if (req.user.role === 'admin') {
        // Admin can change anyone's credentials
        // No verification needed when admin changes other users' credentials
        if (req.user.userId !== userId) {
          // Admin changing another user's credentials - no verification needed
          console.log('Admin changing credentials for another user - no verification required');
        } else {
          // Admin changing their own credentials - verification might be needed (handled by frontend)
          console.log('Admin changing their own credentials');
        }
      } else if (req.user.role === 'co-admin') {
        // Co-admin can change regular user credentials, not admin/co-admin
        if (user.role === 'admin' || user.role === 'co-admin') {
          return res.status(403).json({
            success: false,
            message: 'Co-administrators cannot modify administrator credentials'
          });
        }
        // No verification needed when co-admin changes user credentials
      } else {
        // Regular users can only change their own
        if (req.user.userId !== userId) {
          return res.status(403).json({
            success: false,
            message: 'You can only change your own credentials'
          });
        }
      }

      // Update credentials based on what's provided
      if (newPin) {
        user.pinCode = newPin;
      }
      if (newPassword) {
        user.password = newPassword;
      }
      if (newPattern) {
        user.patternLock = newPattern;
      }
      
      // Handle legacy format for backward compatibility
      if (pin) {
        user.pinCode = pin;
      }
      if (password) {
        user.password = password;
      }

      await user.save();

      // Determine what was changed for logging
      const changedCredentials = [];
      if (newPin || pin) changedCredentials.push('PIN');
      if (newPassword || password) changedCredentials.push('password');
      if (newPattern) changedCredentials.push('pattern');

      // Log activity
      await UserActivity.logActivity(
        req.user.userId, 
        req.user.username, 
        'credentials_changed', 
        { 
          targetUserId: userId, 
          targetUsername: user.username,
          credentialsChanged: changedCredentials,
          isAdminAction: req.user.role === 'admin' && req.user.userId !== userId
        },
        req
      );

      res.json({
        success: true,
        message: `Credentials updated successfully`
      });
    } catch (error) {
      console.error('Error changing credentials:', error);
      res.status(500).json({
        success: false,
        message: 'Error changing credentials',
        error: error.message
      });
    }
  }

  // Get user activity logs
  static async getUserActivity(req, res) {
    try {
      const { userId } = req.params;
      const { limit = 50, page = 1, action, startDate, endDate } = req.query;

      const targetUser = await User.findById(userId);
      if (!targetUser) {
        return res.status(404).json({
          success: false,
          message: 'User not found'
        });
      }

      // Role-based access control
      if (req.user.role === 'admin') {
        // Admin can view all activities
      } else if (req.user.role === 'co-admin') {
        // Co-admin can view regular user activities, not admin/co-admin
        if (targetUser.role === 'admin' || targetUser.role === 'co-admin') {
          return res.status(403).json({
            success: false,
            message: 'Co-administrators cannot view administrator activities'
          });
        }
      } else {
        // Regular users can only view their own
        if (req.user.userId !== userId) {
          return res.status(403).json({
            success: false,
            message: 'You can only view your own activity'
          });
        }
      }

      const query = { userId };
      
      if (action) query.action = action;
      if (startDate && endDate) {
        query.createdAt = {
          $gte: new Date(startDate),
          $lte: new Date(endDate)
        };
      }

      const activities = await UserActivity.find(query)
        .sort({ createdAt: -1 })
        .limit(parseInt(limit))
        .skip((parseInt(page) - 1) * parseInt(limit));

      const total = await UserActivity.countDocuments(query);

      res.json({
        success: true,
        data: {
          activities,
          pagination: {
            current: parseInt(page),
            pages: Math.ceil(total / parseInt(limit)),
            total
          }
        }
      });
    } catch (error) {
      console.error('Error fetching user activity:', error);
      res.status(500).json({
        success: false,
        message: 'Error fetching user activity',
        error: error.message
      });
    }
  }

  // Get system-wide activity analytics (admin only)
  static async getActivityAnalytics(req, res) {
    try {
      const { startDate, endDate } = req.query;
      
      const start = startDate ? new Date(startDate) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const end = endDate ? new Date(endDate) : new Date();

      const [activityStats, userStats] = await Promise.all([
        UserActivity.getActivityStats(start, end),
        UserActivity.getUserStats(start, end)
      ]);

      res.json({
        success: true,
        data: {
          activityStats,
          userStats,
          period: { start, end }
        }
      });
    } catch (error) {
      console.error('Error fetching activity analytics:', error);
      res.status(500).json({
        success: false,
        message: 'Error fetching activity analytics',
        error: error.message
      });
    }
  }

  // Get user information by username (for login flow)
  static async getUserInfo(req, res) {
    try {
      const { username } = req.body;

      if (!username) {
        return res.status(400).json({
          success: false,
          message: 'Username is required'
        });
      }

      // Find user by username
      const user = await User.findOne({ username: username.toLowerCase() }, {
        displayName: 1,
        username: 1,
        role: 1,
        isActive: 1,
        lastLogin: 1
      });

      if (!user) {
        return res.status(404).json({
          success: false,
          message: 'User not found'
        });
      }

      if (!user.isActive) {
        return res.status(403).json({
          success: false,
          message: 'User account is disabled'
        });
      }

      res.json({
        success: true,
        user: {
          displayName: user.displayName,
          username: user.username,
          role: user.role,
          lastLogin: user.lastLogin
        }
      });
    } catch (error) {
      console.error('Error getting user info:', error);
      res.status(500).json({
        success: false,
        message: 'Error retrieving user information',
        error: error.message
      });
    }
  }
}

module.exports = UserController;
