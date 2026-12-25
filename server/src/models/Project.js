import mongoose from "mongoose";

const projectSchema = new mongoose.Schema(
  {
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100
    },
    description: {
      type: String,
      default: "",
      trim: true,
      maxlength: 500
    },
    // Store only the SHA-256 hash; raw API keys are shown once on creation or rotation.
    apiKeyHash: {
      type: String,
      required: true,
      unique: true,
      select: false
    },
    apiKeyPrefix: {
      type: String,
      required: true,
      trim: true
    }
  },
  {
    timestamps: true
  }
);

export const Project = mongoose.model("Project", projectSchema);
