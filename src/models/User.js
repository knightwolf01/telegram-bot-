import mongoose from 'mongoose';

const ConversationSchema = new mongoose.Schema({
  userMessage: {
    type: String
  },
  botResponse: {
    type: String,
    required: true
  },
  timestamp: {
    type: Date,
    default: Date.now
  }
});

const UserSchema = new mongoose.Schema({
  telegramId: {
    type: Number,
    required: true,
    unique: true
  },
  firstName: {
    type: String,
    required: true
  },
  lastName: {
    type: String
  },
  username: {
    type: String
  },
  languageCode: {
    type: String
  },
  registeredAt: {
    type: Date,
    default: Date.now
  },
  conversationHistory: [ConversationSchema] 
});

const User = mongoose.model('User', UserSchema);

export default User;