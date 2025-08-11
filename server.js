const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const Razorpay = require('razorpay');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 5000;

// Initialize Razorpay only if keys are provided
let razorpay = null;
if (process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET) {
  razorpay = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
  });
  console.log('Razorpay initialized successfully');
} else {
  console.log('Razorpay not initialized - API keys not provided');
}

// Security middleware
app.use(helmet());
app.use(cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:3000',
  credentials: true
}));

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100 // limit each IP to 100 requests per windowMs
});
app.use('/api/', limiter);

// Body parsing middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Static files
app.use('/uploads', express.static('uploads'));

// MongoDB connection (optional)
let isMongoConnected = false;

// Skip MongoDB connection for local development
if (process.env.NODE_ENV === 'production' && process.env.MONGODB_URI) {
  mongoose.connect(process.env.MONGODB_URI, {
    useNewUrlParser: true,
    useUnifiedTopology: true,
  })
  .then(() => {
    console.log('Connected to MongoDB');
    isMongoConnected = true;
  })
  .catch((error) => {
    console.error('MongoDB connection error:', error.message);
    console.log('MongoDB not available - some features will be limited');
  });
} else {
  console.log('Running in demo mode - using local storage for demo purposes');
}

// User Schema
const userSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true },
  email: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  role: { type: String, enum: ['user', 'admin'], default: 'user' },
  profile: {
    firstName: String,
    lastName: String,
    avatar: String,
    bio: String,
    phone: String
  },
  subscription: {
    plan: { type: String, enum: ['free', 'basic', 'premium'], default: 'free' },
    startDate: Date,
    endDate: Date,
    isActive: { type: Boolean, default: false }
  },
  preferences: {
    notifications: { type: Boolean, default: true },
    newsletter: { type: Boolean, default: false },
    theme: { type: String, enum: ['light', 'dark'], default: 'light' }
  },
  createdAt: { type: Date, default: Date.now },
  lastLogin: Date,
  isVerified: { type: Boolean, default: false },
  verificationToken: String,
  resetPasswordToken: String,
  resetPasswordExpires: Date
});

// Blog Schema
const blogSchema = new mongoose.Schema({
  title: { type: String, required: true },
  content: { type: String, required: true },
  excerpt: String,
  author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  category: { type: String, required: true },
  tags: [String],
  featuredImage: String,
  status: { type: String, enum: ['draft', 'published', 'archived'], default: 'draft' },
  views: { type: Number, default: 0 },
  likes: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  comments: [{
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    content: String,
    createdAt: { type: Date, default: Date.now }
  }],
  seo: {
    metaTitle: String,
    metaDescription: String,
    keywords: [String],
    canonicalUrl: String
  },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

// Course Schema
const courseSchema = new mongoose.Schema({
  title: { type: String, required: true },
  description: { type: String, required: true },
  instructor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  category: { type: String, required: true },
  level: { type: String, enum: ['beginner', 'intermediate', 'advanced'], required: true },
  price: { type: Number, required: true },
  discountPrice: Number,
  currency: { type: String, default: 'INR' },
  thumbnail: String,
  videoUrl: String,
  duration: String,
  lessons: [{
    title: String,
    description: String,
    videoUrl: String,
    duration: String,
    order: Number,
    isPreview: { type: Boolean, default: false }
  }],
  requirements: [String],
  whatYouWillLearn: [String],
  status: { type: String, enum: ['draft', 'published', 'archived'], default: 'draft' },
  enrollments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  rating: { type: Number, default: 0 },
  reviews: [{
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    rating: Number,
    comment: String,
    createdAt: { type: Date, default: Date.now }
  }],
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

// Product Schema
const productSchema = new mongoose.Schema({
  name: { type: String, required: true },
  description: { type: String, required: true },
  category: { type: String, required: true },
  price: { type: Number, required: true },
  discountPrice: Number,
  currency: { type: String, default: 'INR' },
  images: [String],
  stock: { type: Number, default: 0 },
  sku: { type: String, unique: true },
  specifications: {
    weight: String,
    dimensions: String,
    material: String,
    color: String
  },
  shipping: {
    weight: Number,
    dimensions: {
      length: Number,
      width: Number,
      height: Number
    },
    cost: Number,
    freeShippingThreshold: Number
  },
  status: { type: String, enum: ['active', 'inactive', 'out-of-stock'], default: 'active' },
  tags: [String],
  rating: { type: Number, default: 0 },
  reviews: [{
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    rating: Number,
    comment: String,
    createdAt: { type: Date, default: Date.now }
  }],
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

// Order Schema
const orderSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  items: [{
    type: { type: String, enum: ['course', 'product'], required: true },
    itemId: { type: mongoose.Schema.Types.ObjectId, required: true },
    name: String,
    price: Number,
    quantity: { type: Number, default: 1 }
  }],
  totalAmount: { type: Number, required: true },
  currency: { type: String, default: 'INR' },
  paymentMethod: { type: String, enum: ['razorpay', 'stripe', 'paypal'], required: true },
  paymentId: String,
  paymentStatus: { type: String, enum: ['pending', 'completed', 'failed', 'refunded'], default: 'pending' },
  orderStatus: { type: String, enum: ['processing', 'shipped', 'delivered', 'cancelled'], default: 'processing' },
  shippingAddress: {
    fullName: String,
    address: String,
    city: String,
    state: String,
    zipCode: String,
    country: String,
    phone: String
  },
  trackingNumber: String,
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

// Models
const User = mongoose.model('User', userSchema);
const Blog = mongoose.model('Blog', blogSchema);
const Course = mongoose.model('Course', courseSchema);
const Product = mongoose.model('Product', productSchema);
const Order = mongoose.model('Order', orderSchema);

// File upload configuration
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadPath = 'uploads/';
    if (!fs.existsSync(uploadPath)) {
      fs.mkdirSync(uploadPath, { recursive: true });
    }
    cb(null, uploadPath);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, file.fieldname + '-' + uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({ 
  storage: storage,
  limits: {
    fileSize: 10 * 1024 * 1024 // 10MB limit
  },
  fileFilter: (req, file, cb) => {
    const allowedTypes = /jpeg|jpg|png|gif|pdf|mp4|mov|avi/;
    const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
    const mimetype = allowedTypes.test(file.mimetype);
    
    if (mimetype && extname) {
      return cb(null, true);
    } else {
      cb(new Error('Invalid file type'));
    }
  }
});

// Authentication middleware
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ message: 'Access token required' });
  }

  jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key', (err, user) => {
    if (err) {
      return res.status(403).json({ message: 'Invalid token' });
    }
    req.user = user;
    next();
  });
};

// Admin middleware
const requireAdmin = (req, res, next) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ message: 'Admin access required' });
  }
  next();
};

// API Routes

// Auth Routes
app.post('/api/auth/register', async (req, res) => {
  try {
    if (!isMongoConnected) {
      return res.status(503).json({ message: 'Database not available - registration disabled in demo mode' });
    }
    
    const { username, email, password } = req.body;
    
    // Check if user exists
    const existingUser = await User.findOne({ $or: [{ email }, { username }] });
    if (existingUser) {
      return res.status(400).json({ message: 'User already exists' });
    }
    
    // Hash password
    const hashedPassword = await bcrypt.hash(password, 12);
    
    // Create user
    const user = new User({
      username,
      email,
      password: hashedPassword
    });
    
    await user.save();
    
    // Generate token
    const token = jwt.sign(
      { userId: user._id, role: user.role },
      process.env.JWT_SECRET || 'your-secret-key',
      { expiresIn: '7d' }
    );
    
    res.status(201).json({
      message: 'User created successfully',
      token,
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        role: user.role
      }
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    if (!isMongoConnected) {
      // Demo mode - return a mock successful login
      const { email, password } = req.body;
      if (email === 'demo@ascendequanimity.com' && password === 'demo123') {
        const token = jwt.sign(
          { userId: 'demo-user', role: 'admin' },
          process.env.JWT_SECRET || 'your-secret-key',
          { expiresIn: '7d' }
        );
        
        return res.json({
          message: 'Demo login successful',
          token,
          user: {
            id: 'demo-user',
            username: 'Demo User',
            email: 'demo@ascendequanimity.com',
            role: 'admin'
          }
        });
      } else {
        return res.status(400).json({ message: 'Demo mode: Use demo@ascendequanimity.com / demo123' });
      }
    }
    
    const { email, password } = req.body;
    
    // Find user
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(400).json({ message: 'Invalid credentials' });
    }
    
    // Check password
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: 'Invalid credentials' });
    }
    
    // Update last login
    user.lastLogin = new Date();
    await user.save();
    
    // Generate token
    const token = jwt.sign(
      { userId: user._id, role: user.role },
      process.env.JWT_SECRET || 'your-secret-key',
      { expiresIn: '7d' }
    );
    
    res.json({
      message: 'Login successful',
      token,
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        role: user.role
      }
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// Auth verification endpoint
app.get('/api/auth/verify', authenticateToken, async (req, res) => {
  try {
    if (!isMongoConnected) {
      // Demo mode - return demo user data
      return res.json({
        user: {
          id: 'demo-user',
          username: 'Demo User',
          email: 'demo@ascendequanimity.com',
          role: 'admin'
        }
      });
    }

    const user = await User.findById(req.user.userId).select('-password');
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.json({
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        role: user.role
      }
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// Weather API Route
app.get('/api/weather/:city', async (req, res) => {
  try {
    const { city } = req.params;
    const apiKey = process.env.OPENWEATHER_API_KEY;
    
    if (!apiKey) {
      return res.status(500).json({ message: 'Weather API key not configured' });
    }
    
    const response = await fetch(
      `https://api.openweathermap.org/data/2.5/weather?q=${city}&appid=${apiKey}&units=metric`
    );
    
    const data = await response.json();
    
    if (!response.ok) {
      return res.status(400).json({ message: data.message });
    }
    
    res.json(data);
  } catch (error) {
    res.status(500).json({ message: 'Weather service error', error: error.message });
  }
});

// File Upload Route
app.post('/api/upload', authenticateToken, upload.single('file'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'No file uploaded' });
    }
    
    res.json({
      message: 'File uploaded successfully',
      filename: req.file.filename,
      path: `/uploads/${req.file.filename}`,
      size: req.file.size
    });
  } catch (error) {
    res.status(500).json({ message: 'Upload error', error: error.message });
  }
});

// Blog Routes
app.get('/api/blogs', async (req, res) => {
  try {
    if (!isMongoConnected) {
      // Return mock blog data for demo
      const mockBlogs = [
        {
          _id: 'demo-blog-1',
          title: 'Welcome to Ascend Equanimity',
          content: 'This is a demo blog post showcasing our platform...',
          category: 'General',
          status: 'published',
          author: { username: 'Demo Author', profile: { firstName: 'Demo', lastName: 'Author' } },
          createdAt: new Date()
        }
      ];
      
      return res.json({
        blogs: mockBlogs,
        totalPages: 1,
        currentPage: 1,
        total: 1
      });
    }
    
    const { page = 1, limit = 10, category, status = 'published' } = req.query;
    const query = { status };
    
    if (category) query.category = category;
    
    const blogs = await Blog.find(query)
      .populate('author', 'username profile.firstName profile.lastName')
      .sort({ createdAt: -1 })
      .limit(limit * 1)
      .skip((page - 1) * limit);
    
    const total = await Blog.countDocuments(query);
    
    res.json({
      blogs,
      totalPages: Math.ceil(total / limit),
      currentPage: page,
      total
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

app.post('/api/blogs', authenticateToken, async (req, res) => {
  try {
    if (!isMongoConnected) {
      return res.status(503).json({ message: 'Database not available - blog creation disabled in demo mode' });
    }
    
    const blog = new Blog({
      ...req.body,
      author: req.user.userId
    });
    
    await blog.save();
    await blog.populate('author', 'username profile.firstName profile.lastName');
    
    res.status(201).json({ message: 'Blog created successfully', blog });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// Course Routes
app.get('/api/courses', async (req, res) => {
  try {
    if (!isMongoConnected) {
      // Return mock course data for demo
      const mockCourses = [
        {
          _id: 'demo-course-1',
          title: 'Introduction to Mindfulness',
          description: 'Learn the basics of mindfulness and meditation...',
          category: 'Wellness',
          level: 'beginner',
          price: 999,
          currency: 'INR',
          status: 'published',
          instructor: { username: 'Demo Instructor', profile: { firstName: 'Demo', lastName: 'Instructor' } },
          createdAt: new Date()
        }
      ];
      
      return res.json({
        courses: mockCourses,
        totalPages: 1,
        currentPage: 1,
        total: 1
      });
    }
    
    const { page = 1, limit = 10, category, level, status = 'published' } = req.query;
    const query = { status };
    
    if (category) query.category = category;
    if (level) query.level = level;
    
    const courses = await Course.find(query)
      .populate('instructor', 'username profile.firstName profile.lastName')
      .sort({ createdAt: -1 })
      .limit(limit * 1)
      .skip((page - 1) * limit);
    
    const total = await Course.countDocuments(query);
    
    res.json({
      courses,
      totalPages: Math.ceil(total / limit),
      currentPage: page,
      total
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

app.post('/api/courses', authenticateToken, async (req, res) => {
  try {
    if (!isMongoConnected) {
      return res.status(503).json({ message: 'Database not available - course creation disabled in demo mode' });
    }
    
    const course = new Course({
      ...req.body,
      instructor: req.user.userId
    });
    
    await course.save();
    await course.populate('instructor', 'username profile.firstName profile.lastName');
    
    res.status(201).json({ message: 'Course created successfully', course });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// Payment Routes (Razorpay Integration)

app.post('/api/payment/create-order', authenticateToken, async (req, res) => {
  try {
    if (!razorpay) {
      return res.status(500).json({ message: 'Payment gateway not configured' });
    }
    
    const { amount, currency = 'INR', items } = req.body;
    
    const options = {
      amount: amount * 100, // amount in smallest currency unit
      currency,
      receipt: `order_${Date.now()}`,
    };
    
    const order = await razorpay.orders.create(options);
    
    // Save order to database
    const dbOrder = new Order({
      user: req.user.userId,
      items,
      totalAmount: amount,
      currency,
      paymentMethod: 'razorpay',
      paymentId: order.id
    });
    
    await dbOrder.save();
    
    res.json({ order, dbOrderId: dbOrder._id });
  } catch (error) {
    res.status(500).json({ message: 'Payment error', error: error.message });
  }
});

app.post('/api/payment/verify', authenticateToken, async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, dbOrderId } = req.body;
    
    const crypto = require('crypto');
    const hmac = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET);
    hmac.update(razorpay_order_id + '|' + razorpay_payment_id);
    const generated_signature = hmac.digest('hex');
    
    if (generated_signature === razorpay_signature) {
      // Payment verified, update order status
      await Order.findByIdAndUpdate(dbOrderId, {
        paymentStatus: 'completed',
        paymentId: razorpay_payment_id,
        updatedAt: new Date()
      });
      
      res.json({ message: 'Payment verified successfully' });
    } else {
      res.status(400).json({ message: 'Payment verification failed' });
    }
  } catch (error) {
    res.status(500).json({ message: 'Verification error', error: error.message });
  }
});

// Settings Schema
const settingsSchema = new mongoose.Schema({
  siteName: { type: String, default: 'Ascend Equanimity' },
  siteDescription: { type: String, default: 'Elevate Yourself, Empower Humanity' },
  siteUrl: { type: String, default: 'https://ascendequanimity.com' },
  adminEmail: { type: String, default: 'connect@ascendequanimity.world' },
  adminMobile: { type: String, default: '+918800476741' },
  timezone: { type: String, default: 'UTC' },
  language: { type: String, default: 'en' },
  smtpHost: String,
  smtpPort: { type: String, default: '587' },
  smtpUsername: String,
  smtpPassword: String,
  emailFrom: String,
  enableTwoFactor: { type: Boolean, default: false },
  sessionTimeout: { type: String, default: '30' },
  maxLoginAttempts: { type: String, default: '5' },
  passwordMinLength: { type: String, default: '8' },
  openaiApiKey: String,
  razorpayKeyId: String,
  razorpayKeySecret: String,
  openWeatherApiKey: String,
  emailNotifications: { type: Boolean, default: true },
  pushNotifications: { type: Boolean, default: false },
  smsNotifications: { type: Boolean, default: false },
  allowComments: { type: Boolean, default: true },
  moderateComments: { type: Boolean, default: true },
  allowRegistration: { type: Boolean, default: true },
  defaultUserRole: { type: String, default: 'subscriber' },
  facebookUrl: String,
  twitterUrl: String,
  instagramUrl: String,
  linkedinUrl: String,
  youtubeUrl: String,
  telegramUrl: String,
  whatsappNumber: String,
  updatedAt: { type: Date, default: Date.now }
});

const Settings = mongoose.model('Settings', settingsSchema);

// Admin Routes
app.get('/api/admin/dashboard', authenticateToken, requireAdmin, async (req, res) => {
  try {
    if (!isMongoConnected) {
      return res.json({
        totalUsers: 5,
        totalBlogs: 3,
        totalCourses: 2,
        totalProducts: 4,
        totalOrders: 1,
        totalRevenue: 2500
      });
    }
    
    const totalUsers = await User.countDocuments();
    const totalBlogs = await Blog.countDocuments();
    const totalCourses = await Course.countDocuments();
    const totalProducts = await Product.countDocuments();
    const totalOrders = await Order.countDocuments();
    const totalRevenue = await Order.aggregate([
      { $match: { paymentStatus: 'completed' } },
      { $group: { _id: null, total: { $sum: '$totalAmount' } } }
    ]);
    
    res.json({
      totalUsers,
      totalBlogs,
      totalCourses,
      totalProducts,
      totalOrders,
      totalRevenue: totalRevenue[0]?.total || 0
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// Settings Routes
app.get('/api/admin/settings', authenticateToken, requireAdmin, async (req, res) => {
  try {
    if (!isMongoConnected) {
      return res.json({
        siteName: 'Ascend Equanimity',
        siteDescription: 'Elevate Yourself, Empower Humanity',
        siteUrl: 'https://ascendequanimity.com',
        adminEmail: 'connect@ascendequanimity.world',
        adminMobile: '+918800476741',
        timezone: 'UTC',
        language: 'en',
        smtpHost: '',
        smtpPort: '587',
        smtpUsername: '',
        smtpPassword: '',
        emailFrom: '',
        enableTwoFactor: false,
        sessionTimeout: '30',
        maxLoginAttempts: '5',
        passwordMinLength: '8',
        openaiApiKey: '',
        razorpayKeyId: '',
        razorpayKeySecret: '',
        openWeatherApiKey: '',
        emailNotifications: true,
        pushNotifications: false,
        smsNotifications: false,
        allowComments: true,
        moderateComments: true,
        allowRegistration: true,
        defaultUserRole: 'subscriber',
        facebookUrl: '',
        twitterUrl: '',
        instagramUrl: '',
        linkedinUrl: '',
        youtubeUrl: '',
        telegramUrl: '',
        whatsappNumber: ''
      });
    }
    
    let settings = await Settings.findOne();
    if (!settings) {
      settings = new Settings();
      await settings.save();
    }
    
    res.json(settings);
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

app.put('/api/admin/settings', authenticateToken, requireAdmin, async (req, res) => {
  try {
    if (!isMongoConnected) {
      return res.json({ message: 'Settings updated successfully (demo mode)', settings: req.body });
    }
    
    let settings = await Settings.findOne();
    if (!settings) {
      settings = new Settings(req.body);
    } else {
      Object.assign(settings, req.body);
      settings.updatedAt = new Date();
    }
    
    await settings.save();
    res.json({ message: 'Settings updated successfully', settings });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// Admin Blog Routes
app.get('/api/admin/blogs', authenticateToken, requireAdmin, async (req, res) => {
  try {
    if (!isMongoConnected) {
      const mockBlogs = [
        {
          _id: 'demo-blog-1',
          title: 'Welcome to Ascend Equanimity',
          content: 'This is a demo blog post showcasing our platform...',
          excerpt: 'Welcome to our platform',
          category: 'General',
          tags: ['welcome', 'introduction'],
          status: 'published',
          author: { username: 'Admin', profile: { firstName: 'Admin', lastName: 'User' } },
          createdAt: new Date(),
          updatedAt: new Date()
        }
      ];
      return res.json({ blogs: mockBlogs, total: 1 });
    }
    
    const { page = 1, limit = 10, status } = req.query;
    const query = status ? { status } : {};
    
    const blogs = await Blog.find(query)
      .populate('author', 'username profile.firstName profile.lastName')
      .sort({ createdAt: -1 })
      .limit(limit * 1)
      .skip((page - 1) * limit);
    
    const total = await Blog.countDocuments(query);
    
    res.json({ blogs, total, totalPages: Math.ceil(total / limit), currentPage: page });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

app.put('/api/admin/blogs/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    if (!isMongoConnected) {
      return res.json({ message: 'Blog updated successfully (demo mode)', blog: { ...req.body, _id: req.params.id } });
    }
    
    const blog = await Blog.findByIdAndUpdate(
      req.params.id,
      { ...req.body, updatedAt: new Date() },
      { new: true }
    ).populate('author', 'username profile.firstName profile.lastName');
    
    if (!blog) {
      return res.status(404).json({ message: 'Blog not found' });
    }
    
    res.json({ message: 'Blog updated successfully', blog });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

app.delete('/api/admin/blogs/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    if (!isMongoConnected) {
      return res.json({ message: 'Blog deleted successfully (demo mode)' });
    }
    
    const blog = await Blog.findByIdAndDelete(req.params.id);
    if (!blog) {
      return res.status(404).json({ message: 'Blog not found' });
    }
    
    res.json({ message: 'Blog deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// Admin Course Routes
app.get('/api/admin/courses', authenticateToken, requireAdmin, async (req, res) => {
  try {
    if (!isMongoConnected) {
      const mockCourses = [
        {
          _id: 'demo-course-1',
          title: 'Introduction to Mindfulness',
          description: 'Learn the basics of mindfulness and meditation...',
          category: 'Wellness',
          level: 'beginner',
          price: 999,
          currency: 'INR',
          status: 'published',
          instructor: { username: 'Admin', profile: { firstName: 'Admin', lastName: 'User' } },
          createdAt: new Date(),
          updatedAt: new Date()
        }
      ];
      return res.json({ courses: mockCourses, total: 1 });
    }
    
    const { page = 1, limit = 10, status } = req.query;
    const query = status ? { status } : {};
    
    const courses = await Course.find(query)
      .populate('instructor', 'username profile.firstName profile.lastName')
      .sort({ createdAt: -1 })
      .limit(limit * 1)
      .skip((page - 1) * limit);
    
    const total = await Course.countDocuments(query);
    
    res.json({ courses, total, totalPages: Math.ceil(total / limit), currentPage: page });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

app.put('/api/admin/courses/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    if (!isMongoConnected) {
      return res.json({ message: 'Course updated successfully (demo mode)', course: { ...req.body, _id: req.params.id } });
    }
    
    const course = await Course.findByIdAndUpdate(
      req.params.id,
      { ...req.body, updatedAt: new Date() },
      { new: true }
    ).populate('instructor', 'username profile.firstName profile.lastName');
    
    if (!course) {
      return res.status(404).json({ message: 'Course not found' });
    }
    
    res.json({ message: 'Course updated successfully', course });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

app.delete('/api/admin/courses/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    if (!isMongoConnected) {
      return res.json({ message: 'Course deleted successfully (demo mode)' });
    }
    
    const course = await Course.findByIdAndDelete(req.params.id);
    if (!course) {
      return res.status(404).json({ message: 'Course not found' });
    }
    
    res.json({ message: 'Course deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// Admin Product Routes
app.get('/api/admin/products', authenticateToken, requireAdmin, async (req, res) => {
  try {
    if (!isMongoConnected) {
      const mockProducts = [
        {
          _id: 'demo-product-1',
          name: 'Mindfulness Journal',
          description: 'A beautiful journal for daily mindfulness practice...',
          category: 'Books & Journals',
          price: 499,
          currency: 'INR',
          stock: 50,
          status: 'active',
          createdAt: new Date(),
          updatedAt: new Date()
        }
      ];
      return res.json({ products: mockProducts, total: 1 });
    }
    
    const { page = 1, limit = 10, status } = req.query;
    const query = status ? { status } : {};
    
    const products = await Product.find(query)
      .sort({ createdAt: -1 })
      .limit(limit * 1)
      .skip((page - 1) * limit);
    
    const total = await Product.countDocuments(query);
    
    res.json({ products, total, totalPages: Math.ceil(total / limit), currentPage: page });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

app.put('/api/admin/products/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    if (!isMongoConnected) {
      return res.json({ message: 'Product updated successfully (demo mode)', product: { ...req.body, _id: req.params.id } });
    }
    
    const product = await Product.findByIdAndUpdate(
      req.params.id,
      { ...req.body, updatedAt: new Date() },
      { new: true }
    );
    
    if (!product) {
      return res.status(404).json({ message: 'Product not found' });
    }
    
    res.json({ message: 'Product updated successfully', product });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

app.delete('/api/admin/products/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    if (!isMongoConnected) {
      return res.json({ message: 'Product deleted successfully (demo mode)' });
    }
    
    const product = await Product.findByIdAndDelete(req.params.id);
    if (!product) {
      return res.status(404).json({ message: 'Product not found' });
    }
    
    res.json({ message: 'Product deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// Create new product
app.post('/api/products', authenticateToken, requireAdmin, async (req, res) => {
  try {
    if (!isMongoConnected) {
      const newProduct = {
        _id: 'demo-product-' + Date.now(),
        ...req.body,
        createdAt: new Date(),
        updatedAt: new Date()
      };
      return res.status(201).json({ message: 'Product created successfully (demo mode)', product: newProduct });
    }
    
    const product = new Product({
      ...req.body,
      createdAt: new Date(),
      updatedAt: new Date()
    });
    
    await product.save();
    res.status(201).json({ message: 'Product created successfully', product });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// Public product routes
app.get('/api/products', async (req, res) => {
  try {
    if (!isMongoConnected) {
      const mockProducts = [
        {
          _id: 'demo-product-1',
          name: 'Mindfulness Journal',
          description: 'A beautiful journal for daily mindfulness practice...',
          category: 'Books & Journals',
          price: 499,
          currency: 'INR',
          stock: 50,
          status: 'active',
          images: ['/api/placeholder/300/200'],
          createdAt: new Date(),
          updatedAt: new Date()
        }
      ];
      return res.json({ products: mockProducts, total: 1 });
    }
    
    const { page = 1, limit = 12, category, search } = req.query;
    let query = { status: 'active' };
    
    if (category) {
      query.category = category;
    }
    
    if (search) {
      query.$or = [
        { name: { $regex: search, $options: 'i' } },
        { description: { $regex: search, $options: 'i' } }
      ];
    }
    
    const products = await Product.find(query)
      .sort({ createdAt: -1 })
      .limit(limit * 1)
      .skip((page - 1) * limit);
    
    const total = await Product.countDocuments(query);
    
    res.json({ products, total, totalPages: Math.ceil(total / limit), currentPage: page });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// Admin User Routes
app.get('/api/admin/users', authenticateToken, requireAdmin, async (req, res) => {
  try {
    if (!isMongoConnected) {
      const mockUsers = [
        {
          _id: 'demo-user-1',
          username: 'john_doe',
          email: 'john@example.com',
          role: 'user',
          profile: { firstName: 'John', lastName: 'Doe' },
          isVerified: true,
          createdAt: new Date(),
          lastLogin: new Date()
        }
      ];
      return res.json({ users: mockUsers, total: 1 });
    }
    
    const { page = 1, limit = 10, role } = req.query;
    const query = role ? { role } : {};
    
    const users = await User.find(query)
      .select('-password -resetPasswordToken')
      .sort({ createdAt: -1 })
      .limit(limit * 1)
      .skip((page - 1) * limit);
    
    const total = await User.countDocuments(query);
    
    res.json({ users, total, totalPages: Math.ceil(total / limit), currentPage: page });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

app.put('/api/admin/users/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    if (!isMongoConnected) {
      return res.json({ message: 'User updated successfully (demo mode)', user: { ...req.body, _id: req.params.id } });
    }
    
    const { password, ...updateData } = req.body;
    
    if (password) {
      updateData.password = await bcrypt.hash(password, 10);
    }
    
    const user = await User.findByIdAndUpdate(
      req.params.id,
      updateData,
      { new: true }
    ).select('-password -resetPasswordToken');
    
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    
    res.json({ message: 'User updated successfully', user });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

app.delete('/api/admin/users/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    if (!isMongoConnected) {
      return res.json({ message: 'User deleted successfully (demo mode)' });
    }
    
    const user = await User.findByIdAndDelete(req.params.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    
    res.json({ message: 'User deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// Error handling middleware
app.use((error, req, res, next) => {
  console.error(error);
  res.status(500).json({ message: 'Something went wrong!', error: error.message });
});

// Serve static files in production
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(__dirname, 'build')));
  
  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'build', 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

module.exports = app;